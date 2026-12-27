# H5 · Transfer command handling and transfers

MIPI I3C HCI v1.2 §6.7–§6.8. How Transfer Commands are encoded and addressed, what PIO
and DMA transfers look like from the driver's side, byte ordering in DWORDs, the global
Host Controller Abort, short reads, and the configuration commands for HDR early
termination and monitoring devices.

## 6.7 Transfer Command Handling

In **Active Controller mode**, the host queues transfers through the **TCRI**, the Bus
Controller Logic drives them, and the host reads a response status per transfer. Each
**Command Descriptor** tells the logic who the recipient is (a target, or everyone for a
broadcast CCC) and how to transfer. Details of command/response handling are in **TCRI
§6.2**.

| | Command Descriptor | Response Descriptor |
|---|---|---|
| Size | **2 DWORDs** | **1 DWORD** |
| Format | TCRI **"Format 1: Legacy Format, Indexed"** (TCRI §7.1). A future format would show as a different **CMD_SIZE**. | TCRI |

- **DMA:** commands sit inside **Transfer Descriptors** in driver memory, with **exactly one
  response per command** in the paired ring (H4).
- **PIO:** commands go into COMMAND_QUEUE_PORT and data through XFER_DATA_PORT (H3). (The text
  points to "Section 6.7 for more details" here; it means §6.5.)
- Command types (TCRI §7.1.2), plus HCI's own **Internal Control** type, are chosen by
  **CMD_ATTR** (H11 §8.4).
- **Transfers are limited to 64 KB.**
- **DEV_INDEX (5 bits)** = index into the DAT:
  - **private transfers and direct CCCs:** the controller **fetches the dynamic address from
    DAT[DEV_INDEX]**. Software must point at a valid entry with a valid dynamic address (or a
    group address, for write-type transfers);
  - **broadcast CCCs:** DEV_INDEX is **not used**. Set it to 0.

**Not supported by HCI v1.2:** **HDR-BT**, **multi-lane** in any mode, **CCC flows in HDR
modes**, and several **combo** transfer types needed for e.g. D2D tunnelling. These may come
as extended capabilities or in a future HCI version.

> **Practical consequence.** An HCI v1.2 controller can't send the B15–B17 HDR CCC flows
> or HDR-BT. HDR-DDR private reads and writes are fine; CCCs always go in SDR. If you need
> HDR-BT, you're in vendor-extension territory.

## 6.8 Transfers

### 6.8.1 Transfers in PIO Mode

**The basic sequence:**

1. for a write-type command that uses the Tx queue: **put the TX data into XFER_DATA_PORT
   first**;
2. write the **Command Descriptor** to COMMAND_QUEUE_PORT, **least significant DWORD first**
   (the port is 32 bits wide);
3. when **RESP_READY_STAT** fires, read the response from RESPONSE_QUEUE_PORT;
4. for a read-type command, read the RX data from XFER_DATA_PORT.

**The Tx queue is drained by the controller and the Rx queue by the driver.** Both are
finite, so the driver **shall prevent underflow on writes and overflow on reads**: either
would abort the transaction.

**Writes larger than the Tx queue:**

- set **TX_BUF_THLD**;
- fill the Tx queue up to **TX_DATA_BUFFER_SIZE**, queue the command, then wait;
- on each **TX_THLD_STAT**, write up to the threshold's worth of DWORDs;
- **never let the Tx queue empty before the last DWORD is written.**

**Reads:**

- set **RX_BUF_THLD**, queue the command, read data on each **RX_THLD_STAT**, and never let the Rx
  queue fill completely (**RX_DATA_BUFFER_SIZE**).
- **Short-read gotcha:** the minimum RX_BUF_THLD is **2 DWORDs**, so the **last DWORD** of a
  read, or **the whole of a read of 4 bytes or less**, may never trigger RX_THLD_STAT. So the
  driver **shall use the Response Descriptor's DATA_LENGTH** to know how many bytes arrived and
  **consume the matching number of DWORDs** from the Rx queue, whether or not a threshold
  interrupt fired. Set **RESP_BUF_THLD** so responses are noticed promptly.
- For large reads, **RX_THLD_STAT may fire before the transfer ends** (before the response
  exists): be ready to read data before knowing the final length.

**Response interrupt:** RESP_READY_STAT may **auto-clear** when responses are read (the read acts
as the clear). It follows **RESP_BUF_THLD**.

**Matching data to responses.** The driver must associate RX DWORDs with the right read
response. A **successful** response (ERR_STATUS 0x0) may still be a **short read** (TCRI
§6.2.7): the target ended early with T = 0. In PIO the true length is only clear once you
compare the response's DATA_LENGTH with what you've read. Because the Rx data and the response
queue are read independently (thresholds, other queued commands), **the reading order can
differ**, but the association must be right.

**Other PIO interrupts:**

- queue-level interrupts **set and clear automatically** with the thresholds;
- **TRANSFER_ABORT_STAT** (transfer aborted) and **TRANSFER_ERR_STAT** (error) **must be cleared
  by the driver**.

**Underflow/overflow abort:** the controller **stops processing later commands** after reporting
it. If the aborted transfer was **mid-sequence (TOC = 0)**, it's also reported as a **cancelled
sequence** (H6 §6.12.1).

> **Per-read driver rule:** when a read response arrives with DATA_LENGTH = n, it owns
> exactly ⌈n/4⌉ DWORDs at the head of the RX stream (minus any you already pulled on
> threshold interrupts). Track a per-command "already read" count, or the stream
> desynchronises on the first short read.

### 6.8.2 Transfers in DMA Mode

The driver fills the command ring with **Transfer Descriptors** and updates the enqueue pointer
(H4 §6.6.2). A Transfer Descriptor's data is either:

- one **Data Buffer Pointer** to a contiguous block, or
- a pointer to a **scatter-gather list**: an array of **Memory Descriptors** (H11 §8.7) in **one
  contiguous allocation**, each pointing to a **DWORD-aligned** buffer.

**SG size rules:**

- the list's total size is a **multiple of the Memory Descriptor size**;
- **the sum of buffer sizes ≤ the maximum transfer size**;
- keep lists short: **≤ 0xFF entries** recommended. BLOCK_SIZE (with BLP = 1) could go up to
  0xFFFF, but long lists cost fetch time and memory reads.

**Processing:**

- **The enqueue-pointer write is the doorbell.** The controller runs every new descriptor,
  in order, keeping sequences intact (H6 §6.12), moving data from or to the buffer (single or
  SG).
- **The driver shall set WROC = 1 in every command on a command ring** (so every command gets
  a response, keeping the rings 1:1).

**Example:** the pointers start at 0. The driver advances ENQ to X → descriptors 0…X−1 run.
Later ENQ = X+Y → X…X+Y−1 run.

- One response per descriptor. **IOC = 1** asks for an interrupt. The controller can process any
  number in order **up to ENQ and no further**; **DEQ_PTR** shows how far it got.
- The driver advances **SW_DEQ_PTR** as it consumes responses, in order, **up to DEQ_PTR and no
  further**. Example: the controller produced N responses and the driver handled only M < N; on
  seeing SW_DEQ_PTR move, the controller knows **N − M are pending and may interrupt again**.

**Pointer invariants:**

- On **ENABLE**: the controller sets **its DEQ_PTR to 0**, **re-reads all base pointers**, and
  waits for an ENQ write.
- **Idle ⇔ ENQ = DEQ = SW_DEQ.**
- **The driver shall never let ENQ catch up to SW_DEQ** (that would look empty while actually
  being full). SW_DEQ catching up to ENQ is fine (empty).

```
Step 1 idle:      SwDeq=Deq=Enq → [ ][ ][ ]
Step 2 enqueue:   driver writes TD1, TD2, then Enq += 2       (doorbell)
Step 3 process:   HC runs TD1, TD2; writes RD1, RD2 in the same slots; Deq += 2
Step 4 consume:   driver reads RD1, RD2; SwDeq += 2  → SwDeq=Deq=Enq (idle again)
```

**Multiple bundles:**

- only the bundles enabled through the preamble (RHS_CONTROL) are looked at;
- **the order bundles are started and serviced in is implementation-specific**;
- the arbiter moves to the next valid bundle with pending work (H4 §6.6.5);
- one Ring Headers section per HCI, one preamble, up to 8 bundle offsets; ring memory is given by
  each ring's base LO/HI registers;
- ring interrupts live in each ring header. A completion with IOC raises
  **TRANSFER_COMPLETION_STAT**. **Abort per bundle** via RH_CONTROL.ABORT (H4 §6.6.6).

### 6.8.3 Data Byte Ordering

Payload is an **opaque byte stream** to the controller, carried in **DWORDs** (4 bytes each).
Which byte of a DWORD is "first" depends on the system (little vs big endian). The controller
should match the host. **HC_CONTROL.DATA_BYTE_ORDER_MODE** gives the mode.

**Where the byte order applies:**

| Mode | Applies to |
|---|---|
| PIO | TX DWORDs written to XFER_DATA_PORT; RX DWORDs read from it; **IBI data DWORDs** read from IBI_PORT. **Not the IBI Status Descriptor** (a discrete 32-bit structure). |
| DMA | TX DWORDs fetched from host memory; RX DWORDs written to host memory; IBI data DWORDs written into the IBI data ring |

**Where it does not apply:** any other register, descriptor or structure, whether through PIO
mailboxes or DMA rings. Those are always native 32-bit entities. And **bit order on the bus
never changes**: SDR is always MSb (bit 7) first.

| Mode | Write: bytes sent from each DWORD | Read: bytes stored into each DWORD | Short last DWORD |
|---|---|---|---|
| **Little endian** | [7:0] first, then [15:8], [23:16], [31:24] | first byte → [7:0] | stops before the high bytes; unused bytes are left unused |
| **Big endian** | [31:24] first, then … [7:0] | first byte → [31:24] | stops before the low bytes |

Picture (bytes A, B, C, D… in bus order): **little endian** DWORD0 = `D C B A` (A in bits 7:0,
lowest memory address); **big endian** DWORD0 = `A B C D` (A in bits 31:24).

> **Debug tip.** If a register-index write to a sensor goes to the wrong register only
> when the index byte isn't the first byte of a DWORD, you've got a byte-order mismatch.
> A good test is a 5-byte write `01 02 03 04 05`: check the bus shows the bytes in order and
> that the 5th byte comes from the low (LE) or high (BE) lane of the second DWORD.

### 6.8.4 Host Controller Abort Operation

**HC_CONTROL.ABORT = 1** is the **global abort**. It can be used at any time, idle or mid-transfer.
A typical reason: software sees a **wrong result from a read** (private read, direct read CCC,
direct GET) that didn't halt anything by itself (e.g. no NACK, no bus error), but shows things
going off track.

Effect: **cancel the current transfer and stop processing everything else**: all queues or
rings, **and Scheduled Commands** (H8).

**In every mode:**

- the in-progress transfer is **terminated at the earliest legal point** (no bus errors);
  responses show **ERR_STATUS 0x8 (HC_ABORTED)** or another type-specific code;
  **TRANSFER_ABORT_STAT** fires in **PIO_INTR_STATUS** (PIO) or the **active bundle's
  RH_INTR_STATUS** (DMA);
- **an abort request can't be cancelled** once received;
- the controller enters **ABORTED**: **HC_CONTROL.ABORT reads 1** while it stays there.

**PIO in addition:** later commands **stay** in the command queue (keep them or flush with
RESET_CONTROL). The abort **propagates** to the PIO queues (and to other contexts such as
Scheduled Commands). To resume: **write HC_CONTROL.ABORT = 0, then PIO_CONTROL.ABORT = 0**,
and processing continues if commands remain.

**DMA in addition:** it acts as a **Ring Abort on every valid (enabled and running) bundle** at
that moment:

- those bundles report ABORTED (simultaneously) and **must each be recovered** (H4 §6.6.6);
  bundles that weren't valid are unaffected;
- the controller stays ABORTED until **HC_CONTROL.ABORT = 0**. Then the driver recovers each
  aborted bundle. **A bundle returns to service only if the global ABORTED state is also
  cleared.**
- Bundles **enabled or started later**: while HC_CONTROL.ABORT = 1, nothing is serviced. Once
  cleared, they're serviceable right away (they were never aborted).

**Table 6, what to do with HC_CONTROL.ABORT:**

| Context | ABORT = 1 | After writing 0 |
|---|---|---|
| Scheduled Commands | blocked | write 0 before re-enabling scheduled commands |
| PIO | the command queue is blocked | **then clear PIO_CONTROL.ABORT** (and recover the queues) |
| DMA | all bundles are blocked | **then recover each aborted bundle and clear RH_CONTROL.ABORT** |

> **Abort hierarchy:** global (HC_CONTROL) ⊃ per-context (PIO_CONTROL or each
> RH_CONTROL). Clearing has to go **top down**: global first, then each context. Clearing
> a ring's ABORT while the global ABORT is still set does nothing visible.

### 6.8.5 Support for I3C 'Short' Read-Type Transfers

The controller **shall support short reads** (TCRI §6.2.7: the target ends the read, with T = 0,
before the requested length), **and** any command types that let software choose **whether a
short read counts as an error**.

A short read isn't necessarily an error: some content protocols use variable-length private
reads. Software chooses:

- **(a) short = error**: the controller treats it as a transfer error and **stops processing
  later commands**; or
- **(b) short ≠ error**: if nothing else went wrong, carry on. The driver can still inspect the
  data and, if it decides it *was* an error, start a **Host Controller Abort** later.

### 6.8.6 Support for Transfer Termination and HDR Mode Configuration

**Optional:** special handling for transfers that a **target or a monitoring device can
terminate**. It's configured with an **Internal Control Command** whose **MIPI_CMD = 0x6**,
called a **Configuration Command Descriptor** (H11 §8.4.2.6).

#### 6.8.6.1 Use with HDR Mode Configuration

For targets with HDR **early-termination** support (B16 §6.2.3.4):

1. **First configure the targets with ENDXFER** (as an ordinary CCC transfer).
2. Then send a **command sequence**:
   - a **Configuration Command Descriptor** with **END_XFER_TYPE** (bits 15:12) = **0x1 HDR-DDR**
     or **0x2 HDR-Ternary**, and **END_XFER_CONFIG** (bits 23:16) = **the same byte sent with
     ENDXFER** (e.g. the 0xF7 data byte for DDR);
   - **one or more HDR transfer commands**, all with **TOC = 0** except the last (**TOC = 1**):
     continuous framing (H6 §6.12).
3. The Bus Controller Logic uses those parameters (early-termination pattern use, CRC after
   termination, ACK/NACK flow control) **until the STOP after the HDR Exit**, then returns to
   its **defaults**.

**Why per sequence?** Early termination is new in I3C v1.1; v1.0 targets don't support it. Making
the configuration last only for one sequence lets software use it **only with targets that were
discovered and configured for it**, while everything else uses defaults. **Never put the
Configuration Command Descriptor in front of sequences for unconfigured targets.**

> **Link to B16.** This is the host side of B16's ENDXFER handshake: the target is
> configured once (0xF7, verify, 0xAA, verify), and the host then tells its own bus logic,
> per sequence, to expect the same behaviour on the PRE0 vote and the CRC.

#### 6.8.6.2 Use with Monitoring Device Early Termination

For buses with **monitoring devices** (or targets) that may terminate transfers (full-I3C
F007):

- send a Configuration Command Descriptor with **END_XFER_TYPE = 0x3** and the parameter byte in
  **END_XFER_CONFIG**, then the transfer commands (**TOC = 0 … TOC = 1**);
- the controller **automatically starts the SDR frame with ENDXFER (DB 0xFC)** carrying the same
  byte, so all monitoring devices pick up the parameters;
- the configuration applies until **STOP** (SDR) or **HDR Exit**, then defaults return.

## Check yourself

1. Why can't a PIO driver rely on RX_THLD_STAT to learn that a 3-byte read has finished?
2. In DMA mode, why must WROC be 1 on every command?
3. After a global abort in DMA mode, the driver clears RH_CONTROL.ABORT on bundle 2 but not
   HC_CONTROL.ABORT. Does bundle 2 run?
4. In little-endian mode, a 6-byte write `A B C D E F`: what are the two DWORDs?
