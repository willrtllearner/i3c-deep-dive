# H3 · PIO queue management

MIPI I3C HCI v1.2 §6.5. Programmed-I/O mode: four mailbox ports, queue sizes, the
run/enable state machine, command/response/IBI queue behaviour, the two kinds of
threshold (interrupt and start), and abort/resume.

## 6.5 PIO Queue Management

PIO is for controllers that take **every Transfer Command and its data through register
reads and writes**. No DMA-capable system bus is needed. The PIO register block starts
at **PIO_SECTION_OFFSET** (H10 §7.4.14).

**The four mailbox ports:**

| Port register | Direction | Carries |
|---|---|---|
| **COMMAND_QUEUE_PORT** | write-only | Command Descriptors (H11 §8.4) |
| **RESPONSE_QUEUE_PORT** | read-only | Response Descriptors (§8.5) |
| **XFER_DATA_PORT** | read/write | TX data (write) into the **Tx Data Queue**, RX data (read) from the **Rx Data Queue** |
| **IBI_PORT** | read-only | IBI Status Descriptors (§8.6) **and** IBI payload data |

Plus **QUEUE_SIZE / ALT_QUEUE_SIZE** (read-only sizes) and threshold registers (§6.5.5).

**Sizes:**

| Queue | Maximum |
|---|---|
| Command queue | **255** commands |
| Response queue | **255** responses. Since v1.2 it may differ from the command queue size; **ALT_QUEUE_SIZE** then reports it (v1.1 required them equal) |
| Tx / Rx data queue | **256 DWORDs** each |
| IBI queue | **255 DWORDs**, or **2040 DWORDs** with extended IBI queues (ALT_QUEUE_SIZE) |

**Interrupts and errors.** PIO has its own interrupt registers (thresholds, transfer
errors). **Any transfer error moves the controller to Suspended** (HC_CONTROL.RESUME reads
1). Software can **abort** the PIO queues (PIO_CONTROL.ABORT), and **pause or disable**
them (PIO_CONTROL.RS / ENABLE).

**When are the PIO queues running?** There's one PIO block per Bus Controller. All of
these must hold:

| Condition | Meaning |
|---|---|
| HC_CONTROL.MODE_SELECTOR = **PIO** (if both modes exist) | PIO is the transport |
| HC_CONTROL.**BUS_ENABLE** = ENABLED | the Bus Controller Logic is on |
| HC_CONTROL.**RESUME** = RUNNING (not SUSPENDED) | no unhandled error. **Writing 1 resumes** from the halt/suspend caused by an error. |
| PIO_CONTROL.**ENABLE** = ENABLED | the PIO queues are accessible. **IBIs are now accepted into the IBI queue.** |
| PIO_CONTROL.**RS** = 1 (run) | **command descriptors are processed** and responses are produced |

(v1.1 implicitly enabled the PIO queues whenever the controller was enabled in PIO mode.
v1.2 adds the finer **PIO_CONTROL**, shaped like a ring header's **RH_CONTROL**. v1.0
inferred the mode from enabled ring headers.)

**PIO section FSM** (Fig. 11): Disabled → (ENABLE) → **Enabled** (IBIs accepted; commands
held) → (RS) → **Running** (commands processed) and back.

> **Spec slip.** The text gives the reset default (PIO mode selected) as ENABLE = 1 and
> "RS = 1'b1 (i.e., stopped)". RS = 1 means *running* everywhere else (and the init flow
> in 6.5.1 says to *set* RS to start the queues). Read the default as **RS = 0
> (stopped)**, and always set RS explicitly in the driver.

**Debug extended capability (ID 0x0C):** if present, **QUEUE_STATUS_LEVEL** and
**DATA_BUFFER_STATUS_LEVEL** show actual fill levels. That's handy for knowing when queues
have fully drained when you use large batch thresholds.

**IBI payload chunking in PIO:** an IBI Status Descriptor's DATA_LENGTH is 8 bits, so **at
most 255 bytes per descriptor**. Longer IBIs are **chained** with **LAST_STATUS = 0** on all
but the last descriptor.

**Response generation rule:**

| Transfer | Response Descriptor |
|---|---|
| **Write-type** (RnW = 0) | **optional**: only if there's an **error** or the command has **WROC = 1** ("write response on completion") |
| **Read-type** (RnW = 1) | **always** |

Individual PIO queues can be reset through **RESET_CONTROL** (H10 §7.4.5).

### 6.5.1 PIO Section Initialization

The driver **shall**:

1. read sizes: **QUEUE_SIZE.CR_QUEUE_SIZE**, **RX_DATA_BUFFER_SIZE**,
   **TX_DATA_BUFFER_SIZE**, and if present **ALT_QUEUE_SIZE.ALT_RESP_QUEUE_SIZE** (valid
   when **ALT_RESP_QUEUE_EN = 1**);
2. if IBIs are used: **QUEUE_SIZE.IBI_STATUS_SIZE**, and **ALT_QUEUE_SIZE.EXT_IBI_QUEUE_EN**;
3. (optional) queue thresholds: **QUEUE_THLD_CTRL.CMD_EMPTY_BUF_THLD**, **RESP_BUF_THLD**;
   **DATA_BUFFER_THLD_CTRL.TX_BUF_THLD**, **RX_BUF_THLD**;
4. (optional) start thresholds: **TX_START_THLD**, **RX_START_THLD**;
5. (optional, IBIs) **IBI_STATUS_THLD**, **IBI_DATA_THLD**;
6. if both modes exist: **HC_CONTROL.MODE_SELECTOR = 1 (PIO)**;
7. check that the controller is running: BUS_ENABLE = 1, **RESUME = 0 (running)**, **ABORT =
   0**;
8. check **PIO_CONTROL.ENABLE = 1**, then **set RS** to start.

### 6.5.2 Command Queue Operation

While the queues are running, for each transfer:

1. check there's a **free command slot** and, for writes, **room in the Tx data queue**;
2. **fill the Tx data queue first**, ideally in threshold-sized batches, until the space
   threshold is no longer met (or all data is in);
3. **then write the Command Descriptor**;
4. if not all TX data fitted, the **TX threshold interrupt** asks for the next batch;
5. on completion, a Response Descriptor appears (per the rule above), and the PIO interrupt
   status shows success or error. Software reads the response and clears the interrupt.

**Reads:** data may arrive **before** the response (the response is queued **after** the RX
data). If the Rx queue fills, service the **RX threshold interrupt** by reading a
threshold-sized batch.

**1:1 commands ↔ responses**, except successful writes with WROC = 0 (no response).

**Command queue FSM** (Fig. 12): slots available → software writes TX data (up to full, in
batches) → writes the command → the controller checks for entries → issues it on the bus →
for writes, drains TX (if TX runs dry: **clock stall** and a TX threshold interrupt); for
reads, stores RX (if RX is full: clock stall and an RX threshold interrupt) → response.
Exits to "HW aborted" or "HW suspended" on abort or error.

> **Why data before command?** If the command were queued first, the controller could
> start the bus transfer with an empty TX queue and immediately stall or underrun. Filling
> data first (or using TX_START_THLD) avoids that race.

### 6.5.3 Response Queue Operation

- On completion, the controller queues a Response Descriptor: for successes as WROC and the
  transfer type dictate, and **for errors, always**.
- It raises **RESP_READY_STAT** depending on **RESP_BUF_THLD** (subject to masking and signal
  enable, H7 §6.14).
- The driver should watch **RESP_READY_STAT de-assert** as it drains, so the controller can
  raise it again for the next batch. The driver may process one batch per run and needn't
  always drain the queue completely.
- **Every read of RESPONSE_QUEUE_PORT dequeues one response.** **Reading an empty response
  queue is undefined behaviour**: always gate on status or level.

Response queue FSM (Fig. 13): idle → response available → read → check status → success
→ next; **short packet** (read ended early by the target) → handle; **error** → error
recovery.

### 6.5.4 IBI Queue Operation

- One **IBI queue**, active whenever **PIO_CONTROL.ENABLE = 1**: the Bus Controller Logic
  **ACKs IBIs unless the IBI queue is full**. With ENABLE = 0, it **NACKs all IBIs**.
- The queue stores **IBI Status Descriptors, each followed by its payload**, padded with
  zeros to whole DWORDs.
- **≤255 bytes per descriptor.** An IBI with fewer than 256 bytes uses one descriptor; 256 or
  more needs at least two, and so on. **LAST_STATUS = 1 on the last descriptor** of an
  event, 0 to continue.
- The driver may **abort an IBI payload** if supported (H6 §6.9.4).
- Thresholds can raise interrupts on a given number of statuses or amount of data.

**Example** (Fig. 14): IBI #1 has 257 bytes, so it needs **Status(len 0xFF, not last)** +
64 data DWORDs (bytes 1–255, last DWORD partly padded), then **Status(len 2, last)** + 1 DWORD
(bytes 256–257 + padding). IBI #2 has 3 bytes: **Status(len 3, last)** + 1 DWORD.

**IBI queue FSM** (Fig. 15): idle → IBI arrives → queue not full? → ACK, receive, post
status + data (repeat if more) → interrupt → software reads status, then data. **Hot-Join
and CRR use the same flow.**

> **Driver parsing loop:** read a status DWORD → `len = DATA_LENGTH` → read
> `ceil(len/4)` DWORDs → if `!LAST_STATUS`, keep appending to the same IBI. Getting the
> DWORD rounding wrong desynchronises the whole queue, so test 1-, 4-, 5-, 255- and 256-byte
> payloads.

### 6.5.5 PIO Thresholds

Thresholds let the driver work **one at a time or in batches**, trading latency for fewer
interrupts. **QUEUE_THLD_CTRL** and **DATA_BUFFER_THLD_CTRL** can raise interrupts when:

- a batch of commands can be written (command queue empty-space threshold);
- a batch of responses is pending;
- a batch of IBIs (and data) is pending;
- a batch of RX data is pending;
- a batch of TX data can be written.

Small thresholds give low latency for time-critical use; large thresholds mean fewer wake-ups
where latency is tolerable.

**Interrupt thresholds for data:**

| Field | Interrupt | Fires when | Auto-clears when |
|---|---|---|---|
| **TX_BUF_THLD** | **TX_THLD_STAT** | **free** Tx DWORDs ≥ threshold ("you may write N more") | free entries drop below threshold (queue filled) |
| **RX_BUF_THLD** | **RX_THLD_STAT** | **filled** Rx DWORDs ≥ threshold ("you may read N") | filled entries drop below threshold (queue drained) |

These prevent **TX underflow** and **RX overflow**, either of which ends a transfer early
(H5 §6.8.1).

**Start thresholds** postpone the **next** command until the data queues have a safety
margin:

| Field | Rule |
|---|---|
| **TX_START_THLD** | applies to a **write-type command at the head** of the queue whose data isn't all queued. **Immediate commands, or regular commands with 0 bytes, ignore it.** If the Tx queue already holds **enough DWORDs for the whole DATA_LENGTH**, it proceeds; otherwise **it's postponed** until software writes more, **or lowers the threshold**. |
| **RX_START_THLD** | applies to a **read-type command at the head**. If the Rx queue has **enough free DWORDs for the requested length**, it proceeds; otherwise it waits until software drains RX, **or lowers the threshold**. RX notifications still depend on RX_BUF_THLD, so set both sensibly, or a full Rx queue can stall and then abort a transfer. |

Important consequences:

- **A postponed head blocks everything behind it** (PIO is strictly in order).
- TX_START_THLD's minimum is **2 DWORDs**, but a 1–4 byte write needs only one. The controller
  **compares DATA_LENGTH (bytes) with the DWORDs written** and lets such short writes go once
  their data is present.

> **Tuning recipe.** For a sensor-polling driver: RESP_BUF_THLD = 1 (immediate
> completion), RX_BUF_THLD ≈ half the Rx queue, RX_START_THLD = the largest single read (so
> a read never starts without room), TX_START_THLD = the largest single write (so writes
> never underrun). For bulk streaming, raise the interrupt thresholds to cut interrupt rate.

### 6.5.6 PIO Abort Operation

Triggered by **PIO_CONTROL.ABORT = 1**.

If the queues are **enabled, running and actively processing**:

- the controller **aborts the in-progress transfer at the earliest legal point**, without
  breaking I3C rules (e.g. finishing the current byte and issuing a proper STOP, or Exit in
  HDR);
- aborted transfers report **ERR_STATUS = 0x8 (HC_ABORTED)** and raise
  **TRANSFER_ABORT_STAT** (if enabled) in PIO_INTR_STATUS;
- if a **sequence was cut short** (a command with **TOC = 0** was part of an unfinished
  combined sequence), it also raises **INTR_STATUS.HC_SEQ_CANCEL_STAT**: the sequence ended
  before its TOC = 1 command (H6 §6.12).

If the queues are enabled but **idle or stopped**, nothing is aborted.

**Commands queued behind the aborted one stay in the queue** in the ABORTED state. The
driver decides whether to keep them or **flush the command queue** (RESET_CONTROL) before
queueing new work.

**Resume:**

1. if anything was aborted, clear **TRANSFER_ABORT_STAT** (write 1);
2. clear **PIO_CONTROL.ABORT** (write 0);
3. set **PIO_CONTROL.RS = 1**. This resumes processing **unless** the abort came from the
   **global** Host Controller Abort (H5 §6.8.4), or the controller is still ABORTED.

A **global** abort (HC_CONTROL) shows ABORTED in **both** HC_CONTROL and PIO_CONTROL. A
**PIO-only** abort doesn't imply a global one.

> **Abort is not reset.** Abort stops the bus activity cleanly and freezes the queue.
> Reset (RESET_CONTROL) empties queues. Typical recovery from a hung target: ABORT → read
> responses → optionally flush → maybe a Target Reset (H7 §6.15) → clear ABORT → RS = 1.

## Check yourself

1. A driver queues a 600-byte write with a 256-DWORD Tx queue and TX_START_THLD = 64. Walk
   through the interrupts.
2. Why is reading RESPONSE_QUEUE_PORT when empty dangerous, and how should a driver avoid
   it?
3. An IBI carries 260 bytes. How many IBI Status Descriptors and data DWORDs appear in the
   IBI queue?
4. With PIO_CONTROL.ENABLE = 1 and RS = 0, what happens to an incoming IBI? To a queued
   command?
