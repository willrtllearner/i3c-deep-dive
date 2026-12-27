# H10b · PIO mode registers

MIPI I3C HCI v1.2 §7.5. Every PIO register, at offsets from **PIO_SECTION_OFFSET**:
the four mailbox ports, both threshold registers with their 2^(N+1) encodings, the queue
sizes (including the v1.2 alternate sizes), the PIO interrupt set, and PIO_CONTROL. The
behaviour behind them is in H3 (§6.5) and H5 (§6.8.1).

## 7.5 PIO Mode Registers

All offsets are relative to **PIO_SECTION_OFFSET** (H10 §7.4.14). Present only if PIO is
supported.

| Offset | Register | Access |
|---|---|---|
| +0x00 | COMMAND_QUEUE_PORT | W |
| +0x04 | RESPONSE_QUEUE_PORT | R |
| +0x08 | XFER_DATA_PORT (RX_DATA_PORT / TX_DATA_PORT) | R/W |
| +0x0C | IBI_PORT | R |
| +0x10 | QUEUE_THLD_CTRL | R/W |
| +0x14 | DATA_BUFFER_THLD_CTRL | R/W |
| +0x18 | QUEUE_SIZE | R |
| +0x1C | ALT_QUEUE_SIZE | R |
| +0x20 … +0x2C | PIO_INTR_STATUS / _STATUS_ENABLE / _SIGNAL_ENABLE / _FORCE | |
| +0x30 | PIO_CONTROL | R/W |

### 7.5.1 Command Queue Port (COMMAND_QUEUE_PORT) (PIO + 0x0)

Write-only, 32-bit mailbox. Write a Command Descriptor (H11 §8.4) **least significant DWORD
first**: for the 64-bit descriptor, **DW0 then DW1**. **After the second write the command is
queued.** (Usage: H5 §6.7, §6.8.1.)

### 7.5.2 Response Queue Port (RESPONSE_QUEUE_PORT) (PIO + 0x4)

Read-only. **Each DWORD read dequeues one Response Descriptor** (§8.5). Read only when at least
one is pending, signalled by **PIO_INTR_STATUS.RESP_READY_STAT**.

### 7.5.3 Transfer Data Port (XFER_DATA_PORT) (PIO + 0x8)

One offset, two registers:

| Register | Access | Meaning |
|---|---|---|
| **RX_DATA_PORT** [31:0] RX_DATA | R | reads the **Rx data queue**. Data starts on a 4-byte boundary. A non-multiple-of-4 transfer leaves **unused bytes** at the end; the valid count is the response's **DATA_LENGTH**. Reset value undefined: read on queue status or interrupt. |
| **TX_DATA_PORT** [31:0] TX_DATA | W | writes the **Tx data queue**, starting 4-byte aligned. The controller sends **only DATA_LENGTH bytes** (from the command); padding bytes in the last DWORD are ignored. |

Byte order within DWORDs follows **DATA_BYTE_ORDER_MODE** (H5 §6.8.3).

### 7.5.4 IBI Port (IBI_PORT) (PIO + 0xC)

Read-only. **IBI_DATA [31:0]**: the IBI queue. **The first DWORD of each event is the IBI Status
Descriptor, then its data DWORDs** (4-byte aligned, the tail padded; the valid length is the
descriptor's DATA_LENGTH). With **Auto-Command**, the auto-read data is included. Read only when
a status is pending (**IBI_STATUS_THLD_STAT**).

### 7.5.5 Queue Threshold Control (QUEUE_THLD_CTRL) (PIO + 0x10)

Interrupt thresholds for the command, response and IBI queues, plus the **IBI data segment
size**. (Reset values are indicative.)

| Bits | Field | Reset | Meaning |
|---|---|---|---|
| 31:24 | **IBI_STATUS_THLD** | 1 | raise **IBI_STATUS_THLD_STAT** when **≥ N** IBI statuses are queued (N = 1–255; **0 invalid**). Each status covers a whole payload (≤ 4 × IBI_DATA_SEGMENT_SIZE bytes) or one segment of it. |
| 23:16 | **IBI_DATA_SEGMENT_SIZE** | 1 | **maximum IBI data per status, in DWORDs**: **1–63** (63 DWORDs = 252 bytes; 63 needs an IBI queue of at least 64). Splits long payloads into separately reported segments, so the driver can start reading before the IBI ends ("cut-through"). **With timestamping, use ≥ 4**, so C_REF + C_C2 (16 bytes) fit in one segment. |
| 15:8 | **RESP_BUF_THLD** | 1 | raise **RESP_READY_STAT** when the response queue holds **≥ N** (0 invalid). Values above the queue size act as "full depth". Maximum N = **ALT_RESP_QUEUE_SIZE − 1** if a separate response size exists, else **CR_QUEUE_SIZE − 1**. |
| 7:0 | **CMD_EMPTY_BUF_THLD** | 1 | raise **CMD_QUEUE_READY_STAT** when **≥ N empty** command slots (0 invalid). Values above CR_QUEUE_SIZE − 1 mean full depth. |

> **Interplay with PIO's 255-byte descriptor limit.** In PIO, a status descriptor's
> DATA_LENGTH is 8 bits (≤ 255 bytes, H3). IBI_DATA_SEGMENT_SIZE ≤ 63 DWORDs (252 bytes)
> keeps segments under that limit and also lets drivers react before a long payload ends.

### 7.5.6 Transfer Data Buffer Threshold Control (DATA_BUFFER_THLD_CTRL) (PIO + 0x14)

All four fields use the same **3-bit code N → 2^(N+1) DWORDs** (0 → 2, 1 → 4, … 7 → 256).

| Bits | Field | Reset | Meaning |
|---|---|---|---|
| 31:27 | – | | reserved |
| 26:24 | **RX_START_THLD** | 1 (4 DW) | **start a read only when ≥ 2^(N+1) Rx DWORDs are free** |
| 23:19 | – | | reserved |
| 18:16 | **TX_START_THLD** | 1 (4 DW) | **start a write only when ≥ 2^(N+1) DWORDs have been written** to Tx. **Ignored for immediate-data writes.** (Short writes whose whole length is already present also proceed, H3.) |
| 15:11 | – | | reserved |
| 10:8 | **RX_BUF_THLD** | 1 | **RX_THLD_STAT** when **≥ 2^(N+1) Rx DWORDs** have arrived. The minimum is 2, so **the driver reads the last DWORD(s) by DATA_LENGTH** (H5 §6.8.1). |
| 7:3 | – | | reserved |
| 2:0 | **TX_BUF_THLD** | 1 | **TX_THLD_STAT** when **≥ 2^(N+1) Tx DWORDs are free** |

Rules: **RX thresholds < RX_DATA_BUFFER_SIZE**; **TX thresholds ≤ TX_DATA_BUFFER_SIZE**. The meaning
is unchanged from v1.0/v1.1 (v1.2 just writes them as formulas). (The spec's RX_BUF_THLD text says
"Tx Buffer DWORD entries are received" once: a typo for Rx.)

### 7.5.7 Queue Size (QUEUE_SIZE) (PIO + 0x18)

Read-only; sets the allowed threshold ranges.

| Bits | Field | Encoding |
|---|---|---|
| 31:24 | **TX_DATA_BUFFER_SIZE** | **N → 2^(N+1) DWORDs** (0 → 2 … 7 → 256); 8–15 reserved |
| 23:16 | **RX_DATA_BUFFER_SIZE** | same encoding |
| 15:8 | **IBI_STATUS_SIZE** | IBI queue size: **N DWORDs** (2–255), or **8 × N DWORDs** if **EXT_IBI_QUEUE_EN = 1**. Also bounds IBI_STATUS_THLD. |
| 7:0 | **CR_QUEUE_SIZE** | command (and response) queue size in **entries** (2–255). The command descriptor is 2 DWORDs and the response 1 DWORD. If **ALT_RESP_QUEUE_EN = 1**, this is the **command** queue only. |

**Decoding example:** QUEUE_SIZE = 0x0606_4010 → TX = 2^7 = **128 DWORDs**, RX = **128 DWORDs**,
IBI = **64 DWORDs** (or 512 if extended), command/response = **16 entries**.

### 7.5.8 Alternate Queue Size (ALT_QUEUE_SIZE) (PIO + 0x1C)

New in v1.2. Required if the response queue size differs or the IBI queue is extended. **All zeros
or absent → neither option** (backward compatible). The driver **shall try to read it** during
initialisation.

| Bits | Field | Meaning |
|---|---|---|
| 31:29 | – | reserved |
| 28 | **EXT_IBI_QUEUE_EN** | 1 = IBI queue = **8 × IBI_STATUS_SIZE DWORDs** (16–2040); 0 = IBI_STATUS_SIZE DWORDs (2–255) |
| 27:25 | – | reserved |
| 24 | **ALT_RESP_QUEUE_EN** | 1 = the response queue size is given below; 0 = same as the command queue |
| 23:8 | – | reserved |
| 7:0 | **ALT_RESP_QUEUE_SIZE** | response queue entries (2–255), valid if ALT_RESP_QUEUE_EN = 1 |

An extended IBI queue **doesn't change** how IBI_STATUS_THLD is interpreted.

### 7.5.9 PIO Interrupt Status (PIO_INTR_STATUS) (PIO + 0x20)

| Bit | Field | Access | Set when / cleared how |
|---|---|---|---|
| 31:10 | – | | reserved |
| 9 | **TRANSFER_ERR_STAT** | **R/W1C** | **any transfer error** (details in that command's response) |
| 8:6 | – | | reserved |
| 5 | **TRANSFER_ABORT_STAT** | **R/W1C** | **any transfer aborted** |
| 4 | **RESP_READY_STAT** | R (level) | response entries **≥ RESP_BUF_THLD**; **clears itself** when below |
| 3 | **CMD_QUEUE_READY_STAT** | R (level) | empty command slots **≥ CMD_EMPTY_BUF_THLD**; clears itself |
| 2 | **IBI_STATUS_THLD_STAT** | R (level) | IBI statuses **≥ IBI_STATUS_THLD**; clears as the driver reads |
| 1 | **RX_THLD_STAT** | R (level) | Rx entries **≥ RX_BUF_THLD**; clears itself |
| 0 | **TX_THLD_STAT** | R (level) | free Tx entries **≥ TX_BUF_THLD**; clears itself |

Two kinds: **sticky W1C events** (error, abort) and **level-style queue indications** (bits 4:0)
that follow the queue levels.

> **Compatibility note.** Older driver code knows extra PIO status bits (e.g. queue-full
> warnings/errors at bits 12–19, "PERR" overflow/underflow bits 20–24, TRANSFER_BLOCKED at
> 25, WARN_INS_STOP_MODE at 7). **HCI v1.2 defines only bits 9, 5, 4, 3, 2, 1, 0**; the rest
> are reserved. Treat them as implementation extensions at most.

### 7.5.10 PIO Interrupt Status Enable (PIO_INTR_STATUS_ENABLE) (PIO + 0x24)

The same bit positions with **_STAT_EN** suffixes (R/W, reset 0): TRANSFER_ERR_STAT_EN [9],
TRANSFER_ABORT_STAT_EN [5], RESP_READY_STAT_EN [4], CMD_QUEUE_READY_STAT_EN [3],
IBI_STATUS_THLD_STAT_EN [2], RX_THLD_STAT_EN [1], TX_THLD_STAT_EN [0]. 1 = log into
PIO_INTR_STATUS.

### 7.5.11 PIO Interrupt Signal Enable (PIO_INTR_SIGNAL_ENABLE) (PIO + 0x28)

The same positions, **_SIGNAL_EN** (R/W, reset 0): TRANSFER_ERR [9], TRANSFER_ABORT [5],
RESP_READY [4], CMD_QUEUE_READY [3], IBI_STATUS_THLD [2], RX_THLD [1], TX_THLD [0]. 1 = assert
the host interrupt when the status bit is set.

### 7.5.12 PIO Interrupt Force (PIO_INTR_FORCE) (PIO + 0x2C)

The same positions, **_FORCE** (W): TRANSFER_ERR [9], TRANSFER_ABORT [5], RESP_READY [4],
CMD_QUEUE_READY [3], **IBI_THLD** [2], RX_THLD [1], TX_THLD [0]. Simulates the event, subject to
both enables.

### 7.5.13 PIO Control (PIO_CONTROL) (PIO + 0x30)

Together with HC_CONTROL, it governs PIO operation (H3 Fig. 11).

| Bit | Field | Access | Reset | Meaning |
|---|---|---|---|---|
| 31:3 | – | | | reserved |
| 2 | **ABORT** | R/W | 0 | 1 = **PIO abort request**: stop the current command and hold the rest (H3 §6.5.6); 0 = clear the request (resume). **Only toggle while ENABLE = 1.** |
| 1 | **RS** | R/W | **0** | 1 = **start**, 0 = **stop** processing queued commands. **Stop is graceful**: at the boundary after the current command. Only toggle while ENABLE = 1. |
| 0 | **ENABLE** | R/W | **1** | 1 = PIO queues **accessible** (and IBIs accepted); 0 = **disabled**: software may not access any PIO queue register |

(This settles H3's reset-default question: **ENABLE = 1, RS = 0**.)

> **Driver skeleton (PIO, one read):**
> ```
> wait CMD_QUEUE_READY_STAT
> write COMMAND_QUEUE_PORT ← DW0 ; write COMMAND_QUEUE_PORT ← DW1
> loop: on RX_THLD_STAT read 2^(N+1) DWORDs from XFER_DATA_PORT
> on RESP_READY_STAT: r = read RESPONSE_QUEUE_PORT
>     n = r.DATA_LENGTH ; read the remaining ceil(n/4)-already_read DWORDs
>     if r.ERR_STATUS: handle; write HC_CONTROL.RESUME=1 to resume
> ```

## Check yourself

1. DATA_BUFFER_THLD_CTRL = 0x0003_0201. Decode each threshold in DWORDs.
2. Why is RESP_READY_STAT read-only rather than W1C?
3. ALT_QUEUE_SIZE reads 0x1100_0020 and QUEUE_SIZE.IBI_STATUS_SIZE = 0x20. What are the IBI queue
   and response queue sizes?
4. Why should IBI_DATA_SEGMENT_SIZE be at least 4 when timestamping is on?
