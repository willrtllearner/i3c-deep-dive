# H6 · IBI handling, managed CCC framing, Auto-Command, request handling

MIPI I3C HCI v1.2 §6.9–§6.12. How IBIs reach software in PIO and DMA, controller
timestamps, aborting IBI payloads, **target IBI credit counting**, CCC retries and data
placement, **Auto-Command** (pending-read offload), and command sequencing with TOC,
stalls, timeouts and cancellations.

## 6.9 IBI Handling

**IBI data bytes are stored as DWORDs in the current byte order** (HC_CONTROL.
DATA_BYTE_ORDER_MODE, H5 §6.8.3), in both modes.

### 6.9.1 IBI Handling in PIO Mode

- IBIs go into the **IBI queue** and are read from **IBI_PORT**. Arrival raises
  **PIO_INTR_STATUS.IBI_STATUS_THLD_STAT**.
- The driver **reads one IBI Status Descriptor**, then **DATA_LENGTH bytes' worth of DWORDs**
  from the same port (data in the current byte order; the status descriptor is never
  byte-swapped).
- If **LAST_STATUS = 0**, read the next status descriptor too: same IBI event.
- With **back-to-back IBIs**, tune **QUEUE_THLD_CTRL.IBI_STATUS_THLD** and
  **IBI_DATA_SEGMENT_SIZE** so the queue never fills before the driver drains it, based on the
  queue size, IBI rate and payload sizes.
- **The controller buffers the payload before posting the status**, because the status carries
  the length.
- **Threshold too high** → the driver isn't told in time → the queue fills → the controller
  **NACKs all IBIs, Hot-Joins and CRRs** until it's drained.

### 6.9.2 IBI Handling in DMA Mode

- When an IBI completes on the bus: **IBI_READY_STAT**. It goes into the bundle named by the
  target's **DAT RING_ID**. **Unknown targets go to bundle 0.**
- The status ring's ENQ pointer shows new descriptors. The driver processes them and **advances
  the dequeue pointer** to free them. If a descriptor has data chunks, the driver processes those
  too and **frees them via CHUNK_COUNTER** (H4 §6.6.3.2): it **adds the chunk count** to the
  counter, so the controller never has to read the descriptors itself.
- Payload in chunks uses the byte order in effect **when the IBI was received**.

**The driver procedure:**

1. check that **ENQ is ahead of DEQ**;
2. **read CHUNK_COUNTER** and cache it;
3. read the status descriptor at **DEQ**;
4. check **LAST_STATUS**;
5. read **CHUNKS** and copy those chunks out of the data ring;
6. **advance DEQ by one**;
7. **cached counter + CHUNKS → write CHUNK_COUNTER**;
8. repeat 2–7 while DEQ ≠ ENQ.

Optimisation: free several adjacent descriptors at once (advance DEQ by n, add the total chunks
in one write).

Fig. 24 walk-through:

1. The controller writes descriptors (1) and (2) and fills their chunks. Its internal
   **"Chunk Counter (HW)"** and **next-free-chunk** pointers track this.
2. It advances ENQ.
3. The driver processes up to ENQ (the register CHUNK_COUNTER still reflects the old position).
4. The driver advances DEQ and writes CHUNK_COUNTER += chunks → the controller's internal counter
   catches up, and those chunks are free.

### 6.9.3 Timestamping

If a target's **DAT TS** bit is set (it supports timestamping, B19), the controller adds **two
QWORDs (4 DWORDs)** of **controller timestamps, C_REF and C_C2**, to the IBI data, **before the
MDB**, and the payload length grows by 16 bytes.

- How C_REF and C_C2 are produced and synchronised to a system timer is implementation-specific.
- **The controller doesn't interpret the target's T_C1/T_C2.** Software does the correlation
  (B19's formula) using I3C's definitions and any private contract.
- **PIO:** the counters come right after the first status descriptor from IBI_PORT.
  **DMA:** the **first chunk** starts with C_REF and C_C2.
- The status descriptor's **TS = 1** shows the counters are present. In multi-descriptor IBIs
  **every** descriptor has TS = 1, but the counters appear **only once**, at the start of the
  first portion.

```
offset 0x0  [IBI Status Descriptor, DATA_LENGTH+16]   ← inline in PIO; on status ring in DMA
       0x4  C_REF  (64 b)
       0xC  C_C2   (64 b)
       …    MDB · T_C1 LSB · T_C1 MSB · T_C2 · …
```

(The figure's offsets: in PIO the descriptor sits at offset 0, so C_REF starts at 0x4 and C_C2
at 0xC. In DMA, the first chunk starts directly with C_REF.)

> **Putting it together with B19.** Event time in controller ticks = C_REF − C_C2 ×
> T_C1 / T_C2. C_REF and C_C2 come from this header; T_C1 and T_C2 from the target's payload
> after the MDB. If T_C2 = 0, scale with the GETXTIME frequency instead.

### 6.9.4 IBI Data Abort Operation

Available if **HC_CAPABILITIES.IBI_DATA_ABORT_EN = 1**: the driver can cut short an IBI payload
that's still arriving.

- Enable monitoring with **IBI_DATA_ABORT_CTRL.IBI_DATA_ABORT_MON**. The controller then watches
  for writes to that register with **bit 8 = 1**.
- Once the **first status descriptor** of an accepted IBI has been delivered, the driver can
  abort by writing:
  - **MATCH_IBI_ID** = the descriptor's IBI_ID (the target's dynamic address with RnW = 1);
  - **MATCH_STATUS_TYPE** = the descriptor's STATUS_TYPE, only **000 (REGULAR_IBI)** or **100
    (AUTOCMD_READ)**.
- If they match and that payload (or Auto-Command read) is **still in progress**, the bus logic
  **ends the read at the next byte boundary**, the proper way for the mode (SDR: via the
  T-bit/abort; HDR: that mode's read termination), and sends **at least one more status
  descriptor** (with any remaining bytes), the last with **LAST_STATUS = 1**.
- If it had already ended, nothing happens. **Writes aren't sticky** (they don't affect later
  IBIs). **Non-matching writes are ignored.**
- The driver decides by **length** or by **data pattern**. To react in time it needs **early
  notification** (in PIO, low IBI thresholds), which is less efficient when monitoring isn't
  needed.

### 6.9.5 Target IBI Credit Counting

Available if **HC_CAPABILITIES.IBI_CREDIT_COUNT_EN = 1**, together with the **Target IBI Credit
Counters** extended capability (H10 §7.7.5). It's for buses where targets send **frequent IBIs
with payloads**, so the driver can make sure it has memory for them.

**Model:**

- One **credit counter per target**: a register array indexed like the DAT. Counters are
  **cleared on reset** or when the mechanism is disabled (**TARGET_CREDIT_CONFIG.R/S = 0**).
- **While enabled, DAT IBI_REJECT is ignored**; while disabled, IBI_REJECT applies.
- **On each IBI:**
  - **not enough credit → NACK, then immediately a direct DISEC (DISINT)** to that target;
  - **enough credit → ACK** and receive the payload (+ optional Auto-Command / pending-read
    data), **decrementing** as data arrives.
- **Cost:** **1 credit for the IBI + MDB**, then **1 credit per K bytes** of further payload or
  pending-read data, where **K = 2^(1 + CREDIT_BYTE_COUNT)**. A partial last group costs 1. An IBI
  with no MDB or MDB only costs 1.
- **Credit reaches 0 during or at the end of an IBI/pending read:** the controller **sends DISEC
  (DISINT) after the payload**. Whether it also **terminates the read** depends on
  **TARGET_CREDIT_N.TERM_READ_ZERO_CREDIT**:
  - **0:** keep reading. The driver must be ready for the full maximum payload (more memory than
    the credits imply);
  - **1:** terminate the read when the credit hits 0 (unless the target already ended with
    T = 0), and set **ERROR = 1** in the last status descriptor.

**Driver updates** (write **TARGET_CREDIT_N**):

| Write | Effect |
|---|---|
| **CREDIT_INCR = 1**, CREDIT_COUNT = n | add n, **clamped to the maximum** (from TARGET_CREDIT_TABLE.CREDIT_MAX_SIZE). **If it was 0 → the controller automatically sends ENEC (ENINT).** |
| **CREDIT_DECR = 1**, CREDIT_COUNT = n | subtract n, clamped at 0. If already 0, the update is discarded. **Hitting 0 → automatic DISEC (DISINT).** |
| both set | **discarded** (the driver shall not do this) |
| neither set | no change, but an **acknowledgement report** with the current count is generated |

**Applying an update:** the controller waits until the **credit FSM is idle** (no IBI in
progress) and there's room in the IBI queue/ring, applies it, then posts an **IBI credit
acknowledgement report** (a special IBI Status Descriptor, H11 §8.6.4) **with top priority**.
**Only one update can be pending**: a new request while one is delayed is **dropped**, and later
reported with **IBI_STS = 1**.

**FSM** (Fig. 26): idle (and room) → increment (was zero? → send ENEC) or decrement (now zero? →
send DISEC) → post the status notification. IBI path: check credit → allowed → receive payload and
decrement (zero → DISEC); not allowed → NACK + DISEC, and conditionally notify the host of the
rejected IBI.

**Rejection notifications:** if **IBI_NOTIFY_CTRL.NOTIFY_IBI_REJECTED = 1**, the controller posts
a "rejected" status **once per target while its credit is 0**, not again until the credit goes up
and back down to 0.

**Speed of the DISEC:** it should be immediate. After a **NACK**, drive **Sr** right away and send
DISEC. After a zero-credit **termination**, terminate, then **Sr + DISEC**, so the target applies
it as soon as possible.

> **Subtlety (I3C FAQ Q18.20).** DISEC only stops a target from *sending* IBIs. It may still
> *queue* events internally and fire them all when ENEC arrives. So when you top up credits
> (→ auto ENEC), expect a burst.

## 6.10 Managed CCC Transfer Framing Model

The controller implements the **managed CCC framing** of **TCRI §6.3**: software queues
Transfer Commands for broadcast and direct CCC segments, and the controller generates the 7E,
CCC, Sr and address framing (B8). HCI adds mode-specific rules.

### 6.10.1 Direct CCCs and NACK Retry

DAT entries hold **DEV_NACK_RETRY_CNT** for ordinary transfers. Direct CCCs are special. If the
target **NACKs its address**:

- **at least one retry is always attempted**, even if DEV_NACK_RETRY_CNT says 0, because I3C
  makes the **single retry mandatory** for direct CCCs (B8);
- if DEV_NACK_RETRY_CNT asks for **more** retries, follow it;
- NACKs beyond that → **error** (§6.10.3).

### 6.10.2 Providing Data for Broadcast/Direct Write CCCs

- **PIO:** CCC write data (broadcast, direct write, direct SET segments) goes into the data queue
  as DWORDs, **in command order**, for each command that doesn't use immediate data. Write **all
  the data first, then the commands**, in sequence.
- **DMA:** each command sits in its own Transfer Descriptor. For direct write/SET segments, **each
  descriptor's data pointer points at that target's data**: the 1st descriptor at target 1's data,
  the 2nd at target 2's, and so on. Broadcast descriptors point at their own data and may be mixed
  with direct segments or other broadcasts. **All descriptors of one CCC transfer: same bundle,
  contiguous, not interleaved.** Prepare them all, then ring the doorbell once.
- See TCRI §6.3.1.1.

### 6.10.3 Error Handling for CCC Flows

A response per command as WROC dictates, each reporting its own segment:

- **PIO:** responses for WROC = 1 commands, **all direct read/GET** commands (like any read), and
  **any command whose segment had an error**;
- **DMA:** one response per command (rings are 1:1).

> **Example: direct SETMWL to 3 targets.** Three Transfer Commands (TOC = 0, 0, 1), the
> first carrying CCC 0x89, each with its own DEV_INDEX and 2 data bytes (immediate, or
> data pointer). If target 2 NACKs twice (one mandatory retry), its response reports the
> NACK. The others report success, and the controller then handles the rest of the
> sequence per its error rules (H7).

## 6.11 Auto-Command

Optionally, the controller can **automatically issue a read** to a target right after a matching
IBI. This is the hardware for I3C's **Pending Read Notification** contract (MDB "pending read",
B7/B14). Per target, the driver chooses which **MDB values** trigger it.

**Flow** (Fig. 27): the target's driver registers for Auto-Command (mask, value, mode, HDR command
code) → the HC driver programs the DAT and enables the IBI → the target raises an IBI with MDB →
**hardware compares MDB & mask with value** → on a match it **reads immediately** (in the chosen
mode) → the target knows what to send and ends the read → the data is **coalesced into the IBI
payload** → **one interrupt** → the driver's IBI callback finds everything already in the buffer.

### 6.11.1 Flow of Operation

On an **accepted** IBI from the device in a DAT entry (address match), if **(MDB & mask) ==
AUTOCMD_VALUE**:

- the controller **immediately starts a read** to that device, **before any other IBI or queued
  command**;
- mode = **AUTOCMD_MODE**; for HDR modes the command code = **AUTOCMD_HDR_CODE** (DDR, TSP, TSL);
- **the device knows the offset and length**, and **ends the read itself**;
- the data goes into the **IBI payload buffer**. The driver processes the IBI only when all of it
  has arrived, exactly as if it were ordinary IBI payload.

### 6.11.2 Configuration with DAT

For each device:

- **IBI_PAYLOAD = 1** (the MDB is received);
- **AUTOCMD_MASK**, **AUTOCMD_VALUE**, **AUTOCMD_MODE**, **AUTOCMD_HDR_CMD**.

(The spec spells the mask and HDR-code fields both ways: AUTOCMD_MASK / "AUTOCMD_CMD" and
AUTOCMD_HDR_CMD / AUTOCMD_HDR_CODE. They're the same fields; check H11 §8.1 for the DAT
layout.)

- **The read is unbounded**: it ends when the **target** ends it, or the **controller** ends it
  because the IBI data ring or FIFO is full.
- **Example:** mask 0x0F, value 0x0C → MDBs **0x0C, 0x1C, 0x2C … 0xFC** trigger.
- **Default trap:** mask = value = 0x00 by default, and with IBI_PAYLOAD = 1, **every IBI from that
  device triggers an Auto-Command**, since (MDB & 0) == 0. **To disable, set AUTOCMD_VALUE to a
  non-zero value** (with mask 0 that never matches).
- **HDR read code:** if AUTOCMD_HDR_CODE < 0x80 (not a read code), the controller uses **0x80**;
  otherwise the given code (I3C HDR-DDR read codes are 0x80–0xFF, B16).

### 6.11.3 Data Reporting to IBI Payload Buffer

**HC_CONTROL.AUTOCMD_DATA_RPT** (new in v1.2):

| Value | Reporting | Status descriptors |
|---|---|---|
| **0 coalesced** | Auto-Command data **directly follows** the IBI payload under the **same** status descriptor(s) (H11 §8.6.2). The driver must know the IBI payload length (protocol-specific) to split them. | all **STATUS_TYPE = 000 (REGULAR_IBI)** |
| **1 separated** | the IBI payload's descriptor(s), then **separate** descriptor(s) for the read data (§8.6.6) | IBI part: 000; read part: **100 (AUTOCMD_READ)** |

v1.1 and earlier only had coalesced reporting.

> **Why Auto-Command matters for power.** Without it: IBI → wake the CPU → the driver
> queues a read → wait → second interrupt. With it: one interrupt, with the data already
> there. For a touch controller reporting at 120 Hz, that halves wake-ups and cuts latency
> by a whole software round trip.

## 6.12 Request Handling

- **No transfers to a target before it has a dynamic address** (H2 §6.4): ENTDAA/SETDASA via
  **Address Assignment** commands; SETAASA via a **standard Transfer Command**.
- After that, any supported command types, including **managed-framing CCCs in SDR** (TCRI §6.3).
  Each command names its target (DEV_INDEX), and **the DAT entry must exist first**.
- **Speed and mode** come from the command's **MODE** field (TCRI §6.2.5).

**Sequences with TOC** (TCRI §6.2.4):

| TOC | Meaning | Bus framing |
|---|---|---|
| **1** | last (or only) command | ends with **STOP** (SDR) or HDR Exit + STOP, **so IBIs can be received** |
| **0** | more commands follow in this sequence | ends with **Sr** (SDR) or the HDR Restart Pattern, and the next command continues the frame |

**Don't mix non-Transfer commands into a TOC = 0 sequence**: the result is **undefined**. Finish
with TOC = 1, or make sure the bus is idle (e.g. after an abort or error), before queueing other
command types. **Exception:** some **atomic sequences** defined by HCI start and end with an
**Internal Control** command to request special handling (e.g. the Configuration Command
Descriptor in H5 §6.8.6).

**Avoid sequence stalls:** queue a whole sequence **in one go**. If it doesn't fit (queue or ring
too small, or too long), queue part of it, then **keep monitoring** and add the rest before the
controller runs dry (TCRI §6.4.2).

**Controller duties:**

- **Detect possible stalls or timeouts** and report them as **warnings or errors** (H7 §6.13.2).
- Try to **prevent underflow** as the queue empties: **stall the bus** (where allowed), use
  mode-specific **deferral**, or **slow the clock**.
- If it can't: **cancel the sequence**, ending with **STOP / HDR Exit** as if the last executed
  command had TOC = 1, and raise **INTR_STATUS.HC_SEQ_CANCEL_STAT** (plus the timeout or warning
  interrupts).
- Some content protocols **can't tolerate a forced STOP** where an Sr was needed. **The driver
  decides** whether to carry on after the STOP or **restart the sequence from an earlier
  transfer**. Or it sets **HC_CONTROL.HALT_ON_CMD_SEQ_TIMEOUT** to halt automatically on a
  sequence timeout.
- Optional **alternate methods** for speed/mode transitions or HDR TOC handling must be **disabled
  by default** and enabled explicitly (ideally through an extended capability).
- On a **Host Controller Abort** or **Ring Abort**, in-progress transfers are completed or aborted
  at the earliest opportunity, **even mid-sequence (TOC = 0)**.

### 6.12.1 PIO Mode

- The driver builds the command and optionally its data. Data goes through the **TX data port one
  DWORD at a time**, in the current byte order, and is sent with the mode's signalling. The
  command goes into COMMAND_QUEUE_PORT, **first DWORD first**.
- **The order of data and command "may be arbitrary".** **Processing starts once the command's
  last DWORD is written.** Data can also be **immediate** (inside the command).
- Afterwards, the response (conditionally) and, for reads, the data through the data port. **A
  read that isn't a whole number of DWORDs leaves the next transfer's data starting on a fresh
  DWORD boundary.**
- **Any error halts PIO processing**, and the response reports it. The driver then clears status
  (PIO_INTR_STATUS) and continues through the command port.
- **Sequence stalls:** if the driver hasn't queued the TOC = 1 command and the queue empties,
  that's first a **warning**. It's averted if the next command arrives in time. On a **timeout
  cancel**: a timeout interrupt (§6.13.2) **and HC_SEQ_CANCEL_STAT**.
- **Tx empty during a write, or Rx full during a read** → the transfer is aborted → reported as
  **TRANSFER_ABORT_STAT and a cancelled sequence**.
- **TOC = 1 → STOP** (so IBIs can be received); **TOC = 0 → Sr** and the next command continues.

> **Spec tension.** §6.12.1 says data/command order "may be arbitrary", but §6.8.1 says the
> driver **shall** queue TX data **before** the command (and §6.5.2 shows the same). With
> arbitrary order a command can start with an empty Tx queue. The safe rule: **data first**,
> or rely on **TX_START_THLD** (H3 §6.5.5) to hold the command until its data is present.

### 6.12.2 DMA Mode

- The driver prepares contiguous buffers or SG lists (H2 §6.2.1) and puts the Command Descriptor
  inside a Transfer Descriptor at a ring index (H5 §6.8.2, H11 §8.3). **One ENQ update can submit
  many.**
- **Byte order:** the memory access interface swaps each DWORD to the current mode on fetch
  (writes) and assembles DWORDs on store (reads). This applies to single buffers **and to each SG
  buffer**.
- All memory access goes through the DMA engines using the ring base pointers and each descriptor's
  buffer pointer. The ring controller **watches Tx/Rx buffer levels and outstanding memory
  requests**, and detects when the system bus is **too slow** to sustain a transfer (and the bus
  logic might have to terminate it).
- **The response index equals the command index.** Responses are produced in whatever order the
  arbiter serves bundles. The bundle must be enabled, running, and not halted or aborted.
- **Sequence stalls:** the ring runs dry (**ENQ = DEQ**) before the TOC = 1 descriptor is queued →
  a **warning**, averted by a doorbell in time; otherwise a **timeout interrupt + HC_SEQ_CANCEL_STAT**.

## Check yourself

1. In PIO mode, why must the controller buffer the whole IBI payload before posting the status
   descriptor? What does that imply for the IBI queue size?
2. With credit counting and CREDIT_BYTE_COUNT = 2, how many credits does an IBI with MDB + 20 bytes
   cost?
3. A device's DAT has IBI_PAYLOAD = 1 and default AUTOCMD fields. What happens on every IBI, and how
   do you stop it?
4. Why is mixing an Internal Control command into a TOC = 0 sequence undefined?
