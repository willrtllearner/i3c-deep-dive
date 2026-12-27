# H4 · DMA ring bundles

MIPI I3C HCI v1.2 §6.6. DMA mode: ring bundles, their initialisation, the three
pointers of a command/response pair, the chunked IBI data ring with its monotonic
**chunk counter**, ring header registers, arbitration between bundles, locking, and ring
abort. This is the part of HCI most driver bugs come from, so the pointer rules are
spelled out precisely.

## 6.6 Ring Management

DMA mode needs a system bus with MMIO and DMA. At **RING_HEADERS_SECTION_OFFSET** there's
a preamble (**RHS_CONTROL**: number of headers, header size), then one **Ring Header** per
**Ring Bundle** (up to **8**). Each bundle has:

- a **Command/Response ring pair**: the command/response interface to software;
- an **IBI ring pair** (IBI Status + IBI Data): IBI notifications and payload.

Facts:

- **Up to 255 valid entries** in each command, response and IBI-status ring (fixed limit).
- Each header has a **Run/Stop (RS)** bit, which stops processing of all its rings, and an
  **Enable** bit. A **Disable → Enable sequence resets** that header.
- Several bundles let software give **separate pipes to device groups** with different
  latency behaviour, e.g. one bundle for a latency-critical sensor and one for bulk
  transfers.

### 6.6.1 Ring Bundle Initialization

Memory sizing:

- Command and response rings: **entries × descriptor size** (minimum). The controller may use
  **extra DWORDs per command-ring entry** for its own context (that's why XFER_STRUCT_SIZE is
  read from hardware).
- IBI rings: independent of the command and response rings: the IBI Status Descriptor size ×
  entries, and whatever data ring size you want.

The driver **shall**:

1. **Sizes:** read **CR_SETUP.XFER_STRUCT_SIZE / RESP_STRUCT_SIZE** and
   **IBI_SETUP.IBI_STATUS_STRUCT_SIZE**; set **CR_SETUP.RING_SIZE**; (optionally) set
   **IBI_SETUP.IBI_STATUS_RING_SIZE, CHUNK_SIZE, CHUNK_COUNT**.
2. **Allocate:**

   | Ring | Bytes |
   |---|---|
   | Command | XFER_STRUCT_SIZE × RING_SIZE |
   | Response | RESP_STRUCT_SIZE × RING_SIZE |
   | IBI Status | IBI_STATUS_STRUCT_SIZE × IBI_STATUS_RING_SIZE |
   | IBI Data | **2^(CHUNK_SIZE+2) × CHUNK_COUNT** (a chunk is 4·2^CHUNK_SIZE bytes) |

3. **Enable** the header: RH_CONTROL.ENABLE.
4. The controller then **zeroes its own fields** in **RH_OPERATION1, RH_OPERATION2,
   CHUNK_CONTROL**.
5. **Pointers:** RH_CMD_RING_BASE_LO/HI, RH_RESP_RING_BASE_LO/HI,
   RH_IBI_STATUS_RING_BASE_LO/HI, RH_IBI_DATA_RING_BASE_LO/HI. Memory must be **physically
   contiguous** unless SG is supported and enabled (H2 §6.2.1): with
   **SG_CAPABILITY_CR_EN**, optionally set **RH_CMD_RING_SG / RH_RESP_RING_SG**; with
   **SG_CAPABILITY_IBI_EN**, optionally set **RH_IBI_STATUS_RING_SG / RH_IBI_DATA_RING_SG**,
   each pointing to an array of Memory Descriptors (H11 §8.7).
6. **Zero the driver-owned fields** of RH_OPERATION1, RH_OPERATION2, CHUNK_CONTROL.
7. **Start:** RH_INTR_STATUS_ENABLE / RH_INTR_SIGNAL_ENABLE, then **RH_CONTROL.RS**.

> **Spec nuance: order of enable vs pointers.** This section enables the header (step 3)
> *before* programming base pointers (step 5). §6.1.1 programs pointers and sizes first,
> then enables, and says the driver "shall not modify" ring settings upon enabling.
> Robust drivers program **everything first**, then ENABLE, then RS; that ordering
> satisfies both texts. (The controller zeroes its pointers on ENABLE either way.)

Normally **at least one bundle has an IBI pair**, or no IBIs can be received. **Bundle 0's IBI
pair should always be set up**: Hot-Join requests and IBIs from targets without a DAT entry
land there (H6 §6.9.2), and per H1 §5.4 it *must* be enabled to receive them.

### 6.6.2 Command / Response Ring Pairs

**Three pointers** (Table 4):

| Pointer | Field | Register | Written by | Role |
|---|---|---|---|---|
| **Enqueue pointer** | CR_ENQ_PTR | RH_OPERATION1 | **driver** | command-ring producer. **Writing it is the doorbell.** |
| **Dequeue pointer** | CR_DEQ_PTR | RH_OPERATION2 | **controller** | command-ring consumer **and** response-ring producer |
| **Software dequeue pointer** | CR_SW_DEQ_PTR | RH_OPERATION1 | **driver** | response-ring consumer |

- **One dequeue pointer serves both rings** because each processed Transfer Descriptor
  produces exactly one Response Descriptor **in the same slot index**.
- **Command and response rings always have the same length.**
- Command ring = Transfer Descriptors (H11 §8.3); response ring = Response Descriptors
  (§8.5).
- Each pair is an **independent software interface**: commands in, responses out, same bundle.

**Stopping on errors:**

- **Transfer error** → the controller **stops the bundle** (Stopped state) and raises
  **TRANSFER_ERR_STAT** (if enabled) in that header's RH_INTR_STATUS. Recovery is
  software's job.
- **Software changes Running ⇄ Stopped** → **RING_OP_STAT**.
- Software can also **abort** (§6.6.6).

```
 index:     0     1     2     3     4     5   …  (RING_SIZE-1)
 Command:  [TD]  [TD]  [TD]  [TD]  [  ]  [  ]
 Response: [RD]  [RD]  [  ]  [  ]  [  ]  [  ]
                        ▲            ▲
                     DEQ_PTR      ENQ_PTR      (driver's SW_DEQ_PTR trails behind,
                 (HC: next to do / next          at index 0 here → slots 0,1 have
                  response slot)                 unread responses)
```

#### 6.6.2.1 Command Ring Operation

1. The driver checks for free entries (in an enabled, started bundle), writes **Transfer
   Descriptor(s)**, then **updates ENQ_PTR, which is the doorbell**.
2. On the doorbell, the controller processes descriptors **in order, up to ENQ_PTR and no
   further**.
3. For each one, after the bus transaction, it writes a **Response Descriptor** into the
   response ring.

- **1:1 mapping** between Transfer Descriptors and Response Descriptors, which is why the pair
  shares its management registers.
- **Split long transfers by the width of DATA_LENGTH.** With 16 bits, one descriptor moves at
  most **65 535 bytes**; larger transfers become several descriptors.

Command ring FSM (Fig. 16): idle → entries to process → read the DAT (address) → fetch the
Transfer Descriptor → fetch write data (direct or SG) → bus transfer → response → repeat; full
condition; exits for "HW aborted" / "stop".

> **Classic bug.** "Ring full" is `(ENQ+1) mod SIZE == SW_DEQ`, using the **software**
> dequeue pointer, not CR_DEQ_PTR. A slot isn't free until its *response* has been read.
> Using the hardware DEQ_PTR lets you overwrite a slot whose response the ISR hasn't
> consumed yet.

#### 6.6.2.2 Response Ring Operation

- When a transaction completes, the controller writes the Response Descriptor, **advances
  DEQ_PTR**, and, **if the Transfer Descriptor had IOC = 1** (interrupt on completion), raises
  **TRANSFER_COMPLETION_STAT** in RH_INTR_STATUS (subject to masking and signal enable).
- Success → **ERR_STATUS = 0x0**.
- **The response's index equals its Transfer Descriptor's index.** If the 3rd descriptor caused
  the transfer, the response is in the 3rd slot.
- After processing responses, the driver **writes SW_DEQ_PTR**: this frees slots, and also
  **tells the controller the handler has exited**. **If unprocessed responses remain, the
  controller re-raises the interrupt**, so nothing is lost when responses land while the ISR
  is finishing.

Response ring FSM (Fig. 17): transaction done → optional internal threshold or timeout before
updating DEQ_PTR (implementation choice, for coalescing) → write the response (direct/SG) →
update DEQ_PTR → interrupt check → the driver reads responses → updates SW_DEQ_PTR → more?
(The figure notes that a separate response-ring "full" check isn't needed: equal sizes and
1:1.)

> **Coalescing knob.** Set IOC only on the last descriptor of a batch: one interrupt per
> batch. The controller may also delay DEQ_PTR updates internally (Fig. 17's optional
> threshold/timeout).

### 6.6.3 IBI Ring Pairs

**IBI status ring pointers** (Table 5):

| Pointer | Field | Register | Written by |
|---|---|---|---|
| Enqueue pointer | IBI_ENQ_PTR | RH_OPERATION2 | **controller** (producer) |
| Dequeue pointer | **IBI_DEQ_PTR** | RH_OPERATION1 | **driver** (consumer; the write acts as a doorbell) |

Plus **CHUNK_CONTROL.CHUNK_COUNTER**, which names the **first data chunk** of the IBI Status
Descriptor at the dequeue position (§6.6.3.2).

- The status ring holds **up to 255 IBI Status Descriptors**, each describing a number of
  **data chunks** in the same bundle's data ring.
- Chunks are equal-sized, chosen by **IBI_SETUP.CHUNK_SIZE**. (The spec's example: a 4 KB
  buffer as about 1000 DWORD chunks or 500 QWORD chunks; exactly 1024 and 512.)

#### 6.6.3.1 IBI Status Ring Operation

- One IBI event uses **1 to 255 status descriptors**, each covering **up to 255 chunks**.
- **All chunks of a descriptor are full except the last**: payload is written **without
  gaps**. Up to 255 chunks needs one descriptor; 256 chunks needs at least two, and so on.
  **LAST_STATUS = 1** on the event's final descriptor, 0 to continue. In multi-descriptor
  events, every descriptor before the last should have **all its chunks full**.
- The driver may **abort an IBI payload** if supported (H6 §6.9.4).

**Producer side:** the controller writes descriptor(s), **advances IBI_ENQ_PTR**, and
(optionally) raises **IBI_READY_STAT** in RH_INTR_STATUS. The driver consumes them and
**writes IBI_DEQ_PTR**.

**Never overwrite unconsumed entries:** the controller checks the dequeue pointer first.

**Status ring full** (before or during an IBI): raise **IBI_RING_FULL_STAT**, then
**either**:

- **terminate** the payload: accept a partial entry and mark **LAST_STATUS = 1**; **or**
- **stall** the bus (if possible) until the driver makes room.

If the driver doesn't fix it in time, it **must terminate** the payload **and NACK all new
IBIs** until there's room. The same applies to a full **data** ring (§6.6.3.2).

**Example** (Fig. 18): IBI #1 needs **257 chunks**, so it gets **Status(chunks 0xFF, not
last)** + **Status(chunks 0x02, last)**. IBI #2 needs one chunk: **Status(chunks 0x01, last)**.

IBI ring FSM (Fig. 19): idle → IBI → enough room? → allocate chunks, process data → update
the status descriptor (chunk count) → optional threshold/timeout → update IBI_ENQ_PTR →
interrupt → the driver fetches statuses and data, updates IBI_DEQ_PTR and CHUNK_COUNTER.

#### 6.6.3.2 IBI Data Ring Operation

The controller doesn't know an IBI's length in advance, and status and data memory are
separate, so the data ring is managed as a **circular chunk allocator**:

- For each status descriptor, it allocates **up to 255 chunks** starting at the **first free
  chunk**, **contiguously**, or **wrapping** past the end of the ring to chunk 0.
- At the end of an allocation (255 chunks), if the IBI is still going, it **starts a new
  status descriptor**.
- **Data ring completely full** during an IBI: raise **IBI_RING_FULL_STAT**, then terminate
  (partial, LAST_STATUS = 1) or stall until chunks are freed; if not freed in time,
  terminate. **A new IBI with no free chunks is NACKed** (and the interrupt raised).
- Data within chunks follows the **byte-ordering mode** active when the IBI was received
  (H5 §6.8.3).

**Freeing chunks.** Allocations are freed **oldest first**. The oldest allocation belongs to
the status descriptor at the dequeue position. **CHUNK_CONTROL.CHUNK_COUNTER** tells the
driver where that allocation starts. The driver **reads** CHUNK_CONTROL (which also tells the
controller the driver has started processing), and **writes** it to free chunks. Reset to 0
when the bundle is enabled.

**The freeing protocol** (having read CHUNK_CONTROL while IBI_DEQ_PTR pointed at the
descriptor to be freed, or an earlier one):

1. **advance IBI_DEQ_PTR** (write RH_OPERATION1.IBI_DEQ_PTR): the oldest descriptor is
   consumed;
2. **add that descriptor's CHUNKS to the cached CHUNK_CONTROL value and write it back**.
   **No modulo arithmetic**: just add.

- Several adjacent descriptors can be freed at once: advance IBI_DEQ_PTR by n and add the sum of
  their CHUNKS.
- **After each free, read CHUNK_CONTROL again** before handling the next descriptor, to
  re-learn where its chunks start.

**Why no modulo?** CHUNK_COUNTER is a **monotonic counter** that must accept values **at least
twice** the largest CHUNK_COUNT (so values above 2048 are fine). The worst case: read 0x3FE
(the last position), add up to 0x3FE chunks (the whole ring) → write up to **0x7FC**. The
controller keeps its own internal "Chunk Counter (HW)" and advances it by the difference;
it **doesn't need to read the status descriptors** to know how much to free. (How it does this
internally is vendor-specific.)

- **There is no visible data-ring enqueue pointer.** The controller keeps an internal
  first-free pointer, which **must never pass the chunk counter**.

> **Driver pseudo-code (IBI ISR):**
> ```
> while (IBI_ENQ_PTR != my_deq):
>     cc = read(CHUNK_CONTROL)            # first chunk of status[my_deq]
>     st = status_ring[my_deq]
>     copy st.CHUNKS chunks starting at (cc mod CHUNK_COUNT), wrapping
>     my_deq = (my_deq + 1) mod IBI_STATUS_RING_SIZE
>     write(RH_OPERATION1.IBI_DEQ_PTR, my_deq)
>     write(CHUNK_CONTROL, cc + st.CHUNKS)   # plain add, no modulo
>     if st.LAST_STATUS: deliver assembled IBI
> ```

#### 6.6.3.3 IBI Data Ring Configuration Changes

To change chunk size or the data buffer:

1. stop the bundle;
2. save the current **enqueue pointer** (old ENQ);
3. save the current **chunk size** (old chunk);
4. disable the bundle;
5. allocate the new buffer; update chunk size and data head pointer;
6. start/run the IBI ring;
7. **drain the old ring up to the old ENQ, using the old chunk size**;
8. switch to the new data head and chunk size;
9. enable the bundle;
10. free the old buffer;
11. carry on with the new one.

Why variable chunks: set the chunk size to the **typical payload** (often a DWORD) for memory
efficiency and simple management, or go large for big payloads. Maximum data ring: **256-byte
chunks × 1023 chunks = 261 888 bytes**. The chunk size is a **scaling factor**: the same
descriptor format covers small and large buffers. Only reconfigure in special cases: on a
**Hot-Join** (a new device with bigger IBIs), or where memory is very tight.

### 6.6.4 Ring Header Registers

```
RING_HEADERS_SECTION_OFFSET →
  RHS_CONTROL (preamble): HEADER_SIZE · MAX_HEADER_COUNT_CAPABILITY (HW) · MAX_HEADER_COUNT (SW)
  RH0_OFFSET … RH7_OFFSET
  Ring Header n:
    CR_SETUP        : XFER_STRUCT_SIZE · RESP_STRUCT_SIZE · RING_SIZE
    IBI_SETUP       : IBI_STATUS_STRUCT_SIZE · IBI_STATUS_RING_SIZE · CHUNK_SIZE · CHUNK_COUNT
    CHUNK_CONTROL   : CHUNK_COUNTER
    RH_INTR_STATUS / _STATUS_ENABLE / _SIGNAL_ENABLE / _FORCE
    RH_STATUS       : abort status · ring status (running) · enable status · LOCKED
    RH_CONTROL      : ABORT · RS (run/stop) · ENABLE
    RH_OPERATION1   : IBI_DEQ_PTR · CR_SW_DEQ_PTR · CR_ENQ_PTR      (driver-written)
    RH_OPERATION2   : IBI_ENQ_PTR · CR_DEQ_PTR                      (controller-written)
    RH_CMD_RING_BASE_LO/HI · RH_RESP_RING_BASE_LO/HI
    RH_IBI_STATUS_RING_BASE_LO/HI · RH_IBI_DATA_RING_BASE_LO/HI
    RH_CMD_RING_SG · RH_RESP_RING_SG · RH_IBI_STATUS_RING_SG · RH_IBI_DATA_RING_SG  (BLP + size)
```

Note the split: **RH_OPERATION1 holds everything the driver writes, RH_OPERATION2 everything
the controller writes.** One MMIO write updates both CR_ENQ_PTR and CR_SW_DEQ_PTR, so be
careful to write back the **current** value of the field you're not changing. Full details
in H10 §7.6.

### 6.6.5 Ring Bundle Servicing

With several bundles, the **ring controller arbitrates** among those that are: within
RHS_CONTROL.MAX_HEADER_COUNT, configured (base addresses), and **enabled and running**. It
**never** selects DISABLED, STOPPED or ABORTED bundles.

- Aim: **fair** servicing, so nothing waits unduly.
- **Don't break command sequences:** if a sequence's final descriptor (TOC = 1 after TOC = 0,
  H6 §6.12) is known to be queued, finish the sequence first.
- Don't break the **atomicity of a set of descriptors queued with one doorbell** (unless
  otherwise allowed), and don't disrupt the transfers of an I3C content protocol.
- Implementers may add other priority schemes through a vendor extended capability.

#### 6.6.5.1 Ring Bundle Switching

Before switching to another bundle with pending work:

- If the previous command **didn't end the frame** (TOC = 0: no STOP or Exit) and the **mode
  is the same**, then the **TCRI §6.2.5 rules** apply for any speed or mode differences in the
  framing still in progress.
- If the switch **forces a STOP or HDR Exit** (the new bundle's first command uses a different
  MODE), or any other unexpected condition needs reporting, the **interrupt is reported in the
  new bundle's** RH_INTR_STATUS.

#### 6.6.5.2 Ring Bundle Locking

Software can **pin** the ring controller to one bundle with the **Ring Bundle Lock**
sub-command (an **Internal Control Command**, H11 §8.4.2.1), queued on **that bundle's
command ring**:

- Another bundle already locked → **NACK (ERR_STATUS 0x5)**.
- Otherwise the controller locks to **the bundle whose ring carried the command** (implicitly).
  If that bundle isn't the one being served right now, it locks when arbitration reaches it.
- It stays locked until a **Ring Bundle Unlock** arrives **on the same ring**.
- Lock and unlock succeed with **0x0**. Once the lock command is actually processed, rejection
  only happens on an internal or configuration problem (then 0x5). There can't be contention:
  no other ring is being processed.
- **While locked**, even if that bundle errors, halts, stops or is aborted, **the arbiter does
  not switch away** until unlocked or resumed.
- **RH_STATUS.LOCKED** shows the state.

> **Use case.** A content protocol that needs several transfers in a row with no other
> traffic between them (e.g. a firmware-update handshake) across multiple doorbells.
> Lock, do it, unlock. Forget to unlock and the other bundles starve.

### 6.6.6 Ring Abort Operation

Set **RH_CONTROL.ABORT = 1**.

**If the bundle is valid and currently active:**

- the in-progress transfer is **terminated at the earliest legal point** (no I3C bus errors);
- aborted transfers report **ERR_STATUS 0x8 (HC_ABORTED)** and **TRANSFER_ABORT_STAT**;
- **RING_OP_STAT** signals the change to **ABORTED**;
- a cut sequence (TOC = 0 pending) also raises **INTR_STATUS.HC_SEQ_CANCEL_STAT**.

**If valid but not active, or enabled but not running:** nothing is aborted, but **RING_OP_STAT**
signals ABORTED and the bundle **leaves the arbitration pool immediately**.

After the notification, the driver does any recovery needed. **Descriptors queued after the
aborted one stay in the ring.** The driver keeps them, replaces them, or overwrites them with
**NoOp Internal Control Commands** (H11 §8.4.2).

**Resume:**

1. clear the ring operation status interrupt (write 1; the text calls it **RH_OP_STAT** here
   and **RING_OP_STAT** elsewhere: the same bit);
2. clear **TRANSFER_ABORT_STAT** if anything was aborted;
3. clear **RH_CONTROL.ABORT** (write 0);
4. **write CR_ENQ_PTR** (RH_OPERATION1). This **restarts** the ring, and remaining descriptors run
   (H5 §6.8.2), unless the abort came from the **global** Host Controller Abort (§6.8.4) or the
   controller is still ABORTED.

A **global** abort shows ABORTED in HC_CONTROL **and** RH_CONTROL. A ring-only abort doesn't
imply a global one.

> **NoOp trick.** To cancel specific queued descriptors after an abort without
> reshuffling the ring, overwrite them in place with NoOp Internal Control Commands and
> write CR_ENQ_PTR. The 1:1 response mapping stays intact: each NoOp still produces a
> response in its slot.

## Check yourself

1. Why does the command/response pair need three pointers but the IBI status ring only two?
2. The driver frees two IBI status descriptors with CHUNKS = 255 and 3, having read
   CHUNK_COUNTER = 0x3F0 (CHUNK_COUNT = 1023). What does it write back?
3. A bundle is locked and its current transfer gets a NACK error. Can another bundle run?
4. What's wrong with computing "command ring full" from CR_DEQ_PTR?
