# H10d · Extended capability registers

MIPI I3C HCI v1.2 §7.7. The linked list of optional register structures: the header, the
ID table, and every defined structure: hardware identification, controller config,
multi-bus, IBI credit counters, Dead Bus Recovery, debug, the three Scheduled Commands
handler types, and Standby Controller mode. Behaviour lives in H6, H8 and H9; this chapter
is the bit-level reference.

## 7.7 Extended Capabilities Registers

Offsets are relative to **EXT_CAPS_SECTION_OFFSET**. Each structure = one capability,
identified by its ID.

| ID | Capability | Section |
|---|---|---|
| 0x00 | **end-of-list marker** | §7.3.2 |
| 0x01 | Hardware Identification | 7.7.2 |
| 0x02 | Controller (extended) Configuration | 7.7.3 |
| 0x03 | Multi-Bus Instance (**first bus controller instance only**) | 7.7.4 |
| 0x04–0x09 | reserved (MIPI Software WG) | – |
| 0x0A | Target IBI Credit Counters | 7.7.5 |
| 0x0B | Dead Bus Recovery | 7.7.6 |
| 0x0C | Debug Specific | 7.7.7 |
| 0x0D | Scheduled Commands, Handler Type 1 (Simple Table) | 7.7.8 |
| 0x0E | Scheduled Commands, Handler Type 2 (Command Sequence) | 7.7.9 |
| 0x0F | Scheduled Commands, Handler Type 3 (Schedule Buffer) | 7.7.10 |
| 0x10–0x11 | reserved | – |
| 0x12 | Standby Controller Mode | 7.7.11 |
| 0x13–0xAF | reserved | – |
| 0xB0–0xBF | Target-Specific | 7.7.12 |
| 0xC0–0xCF | **Vendor-Specific** | 7.7.13 |
| 0xD0–0xFF | reserved | – |

Reserved IDs may be defined later, in a newer HCI or in a separate **HCI Feature
Specification**.

### 7.7.1 Extended Capability Header (EXTCAP_HEADER)

| Bits | Field | Meaning |
|---|---|---|
| 31:24 | – | reserved |
| 23:8 | **CAP_LENGTH** | structure length **in DWORDs, including this header**. Next structure = this base + **CAP_LENGTH × 4**. Minimum 1, which is only meaningful for the end marker. |
| 7:0 | **CAP_ID** | 0x00 = end of list; otherwise see the table above |

```c
for (off = ext_caps; ; off += 4 * len) {
    hdr = rd(off); id = hdr & 0xff; len = (hdr >> 8) & 0xffff;
    if (id == 0x00) break;          // end marker
    handle(id, off);                 // registers at off+4, off+8, …
}
```

### 7.7.2 Hardware Identification (ID = 0x01)

Three read-only registers.

#### 7.7.2.1 Component Manufacturer (COMP_MANUFACTURER) (+ 0x04)

**MIPI_VENDOR_ID [31:0]**: the **MIPI Manufacturer ID** of the controller's vendor.

#### 7.7.2.2 Component Version (COMP_VERSION) (+ 0x08)

**I3C_VER_ID [31:0]**: vendor-assigned component version.

#### 7.7.2.3 Component Type (COMP_TYPE) (+ 0x0C)

**I3C_PRODUCT_ID [31:0]**: vendor-assigned product ID or type.

(These are what a driver uses for **quirk tables**: vendor ID + product + version.)

### 7.7.3 Controller Config (ID = 0x02)

#### 7.7.3.1 Controller Config (CONTROLLER_CONFIG) (+ 0x04)

| Bits | Field | Meaning |
|---|---|---|
| 31:6 | – | reserved |
| 5:4 | **OPERATION_MODE** (R, reset 1) | **1 = controller role only** (active controller); 2 = target role only (**not supported in v1.2**); **3 = both** (active + secondary); 0 illegal |
| 3:0 | – | reserved |

### 7.7.4 Multi-Bus Instance (ID = 0x03)

Lets one hardware function (e.g. one PCIe B/D/F) serve **up to 15 I3C buses**, each with its own
HCI register set and Bus Controller Logic. **Only required in instance 0's list** (absolute base
0x0 / BAR0). Each instance's offsets are relative to **its own HCI entry point**.

#### 7.7.4.1 Bus Controller Instance Count (+ 0x04)

**BUS_CTRL_INSTANCE_COUNT.INSTANCE_COUNT [3:0]**: number of **additional** instances (total − 1).

#### 7.7.4.2 Bus Controller Instance Offset (+ 0x08 + 4*(INSTANCE_NUMBER-1))

An array: **BUS_CTRL_INSTANCE_##_OFFSET.INSTANCE_OFFSET [31:0]** = offset **from the absolute base
0x0** to that instance's HCI_VERSION. Maximum 15 instances.

**Spec example:** instance 0 at 0x0, instance 1 at **0x400**, instance 2 at **0x1200** → count = 2,
offsets 0x400, 0x1200. (Optionally instance 0 can be listed too: count 3, with one entry 0x0.)

### 7.7.5 Target IBI Credit Counters (ID = 0x0A)

The credit mechanism of H6 §6.9.5: one counter per target, an array **the same size as the DAT,
index for index**.

**Example layout** (8 DAT entries): +0x04 TARGET_CREDIT_TABLE, +0x08 TARGET_CREDIT_CONFIG,
+0x0C…+0x28 TARGET_CREDIT_0…7.

#### 7.7.5.1 Target Credit Table (TARGET_CREDIT_TABLE) (+ 0x04)

| Bits | Field | Meaning |
|---|---|---|
| 31:12 | – | reserved |
| 11:8 | **CREDIT_MAX_SIZE** (R) | **counter width − 1** (0-based): 1 → 2 bits (0–3 credits), 3 → 4 bits (0–15), 5 → 6 bits (0–63), 15 → 16 bits (0–65535). Valid 1–15. |
| 7:6 | – | reserved |
| 5:0 | **TABLE_SIZE** (R) | entries, **1-based** (1–32); **must equal DAT TABLE_SIZE** |

#### 7.7.5.2 Target Credit Configuration (TARGET_CREDIT_CONFIG) (+ 0x08)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31 | **R/S** | R/W | enable (1) / disable (0) the credit mechanism. **Change other fields only while disabled.** Disabling clears all counters. |
| 30:4 | – | | reserved |
| 3:0 | **CREDIT_BYTE_COUNT** | R/W (reset 1) | **bytes per credit = 2^(value+1)**: 1 → 4 B, 4 → 32 B, 9 → 1024 B (valid 1–9). Read-only while enabled. |

#### 7.7.5.3 Target Credit Count (TARGET_CREDIT_##) (+ offset varies)

At **+0x0C + 4 × index** (index = DAT index).

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31 | **CREDIT_INCR** | W | add CREDIT_COUNT (never set both bits 31 and 30) |
| 30 | **CREDIT_DECR** | W | subtract CREDIT_COUNT |
| 29:17 | – | | reserved |
| 16 | **TERM_READ_ZERO_CREDIT** | R/W | **1 = terminate** the payload read when the credit reaches 0; 0 = keep reading |
| 15:0 | **CREDIT_COUNT** | R/W | **read:** remaining credits (0 → IBIs NACKed + DISEC DISINT). **Write:** the amount to add or subtract. Width per CREDIT_MAX_SIZE. |

(Write semantics, auto ENEC/DISEC and the acknowledgement report: H6 §6.9.5.)

### 7.7.6 Dead Bus Recovery (ID = 0x0B)

Implements I3C **Error Type DBR** handling (B10) plus the logic to test for a dead bus (no active
controller answering a START request). Works on its own or with Standby Controller mode (this
spec's §7.7.11, or a vendor equivalent), as long as the controller can join as either active or
standby.

#### 7.7.6.1 Dead Bus Recovery Engage (DBR_ENGAGE) (+ 0x04)

Write-only. It **configures and arms** the mechanism; the test actually runs when the matching
**Internal Control command** is queued (H11 §8.4.2.8).

| Bits | Field | Meaning |
|---|---|---|
| 31:23 | – | reserved |
| 22:16 | **DBR_IBI_ADDRESS** | the address to drive as an IBI if DBR_MODE = 1 and the active controller answers the START request |
| 15:10 | – | reserved |
| 9:8 | **DBR_ASX_TIMING** | how long to wait for the active controller (per its last ENTASx activity state). **0–2 are illegal** under I3C; **3 = 50 ms** (the tCAS maximum for ENTAS3). After that, claim the role. |
| 7 | – | reserved |
| 6:4 | **DBR_MODE** | what to do **if the active controller responds**: **0 SDA_QUICK_RELEASE** (let go of SDA, drive no address); **1 USE_IBI_ADDRESS**; **2 USE_HJ_ADDRESS** (simulate a Hot-Join); **3 USE_CR_DEVICE_ADDR** (use CONTROLLER_DEVICE_ADDR's DA, only if valid); **4 implementer-defined** (secondary logic tests the bus and picks the initial role per §6.17.1). Others reserved. **If the chosen address wins arbitration, no IBI payload is sent.** |
| 3:0 | **DBR_VERIF_KEY** | **0xD = ENGAGE** (other fields are valid); any other value = ignore the write |

- If standby mode isn't supported or enabled, **BUS_ENABLE must be 0** before using DBR, so a
  controller that *is* the active controller can't "test for a dead bus" against itself.
- **No response to the START request → the controller sets BUS_ENABLE itself and becomes active**
  (I3C DBR).

### 7.7.7 Debug Specific (ID = 0x0C)

All MIPI-defined debug registers live here.

#### 7.7.7.1 Queue Status Level (QUEUE_STATUS_LEVEL) (+ 0x04)

PIO only (DMA drivers compute levels from ring pointers).

| Bits | Field | Meaning |
|---|---|---|
| 31:29 | – | reserved |
| 28:24 | **IBI_STATUS_CNT** | IBI status entries in the IBI queue |
| 23:16 | **IBI_BUFFER_LVL** | IBI queue entries used |
| 15:8 | **RESPONSE_BUFFER_LVL** | response queue entries |
| 7:0 | **CMD_QUEUE_FREE_LVL** | free command entries (reset = queue depth) |

(Older drivers read similar data from "QUEUE_CUR_STATUS" in the PIO block: in v1.2 it's here.)

#### 7.7.7.2 Data Buffer Status Level (DATA_BUFFER_STATUS_LEVEL) (+ 0x08)

| Bits | Field | Meaning |
|---|---|---|
| 31:16 | – | reserved |
| 15:8 | **RX_BUF_LVL** | Rx DWORDs in use |
| 7:0 | **TX_BUF_FREE_LVL** | free Tx DWORDs (reset = depth) |

#### 7.7.7.3 Present State Debug (PRESENT_STATE_DEBUG) (+ 0x0C)

(The title says "BASE + 0x0C"; it's +0x0C within this structure.)

| Bits | Field | Meaning |
|---|---|---|
| 31:28 | – | reserved |
| 27:24 | **CMD_TID** | TID of the currently executing command |
| 23:22 | – | reserved |
| 21:16 | **BCL_TFR_ST_STATUS** | bus-logic **state**: 0 IDLE, 1 START, 2 RESTART, 3 STOP, 4 START_HOLD (target-initiated START), 5 BCAST_WRITE (7E/W), 6 BCAST_READ (7E/R), 7 DAA, 8 ADDR, 0xB CCC, 0xC HDR (command), 0xD WR, 0xE RD, 0xF IBI_ADR_READ, 0x10 IBI_DIS (auto-disable), 0x11 HDR_DDR_CRC, 0x12 CLOCK_EXT, **0x13 HALT**, 0x14 IBI_READ |
| 15:14 | – | reserved |
| 13:8 | **BCL_TFR_STATUS** | **transfer type**: 0 IDLE, 1 BCAST_WRITE (broadcast CCC), 2 TARGET_WRITE (direct CCC write), 3 TARGET_READ (direct CCC read), 4 ENTDAA, 5 SETDASA, 6 I3C_SDR_WRITE, 7 I3C_SDR_READ, 8 I2C_SDR_WRITE, 9 I2C_SDR_READ, 0xA HDR_TS_WRITE, 0xB HDR_TS_READ, 0xC HDR_DDR_WRITE, 0xD HDR_DDR_READ, 0xE IBI, **0xF HALTED** |
| 7:2 | – | reserved |
| 1 | **SDA_LINE_SIGNAL_LEVEL** | synchronised SDA (reset 1), for recovery and debug |
| 0 | **SCL_LINE_SIGNAL_LEVEL** | synchronised SCL (reset 1) |

> **This is your hung-bus probe.** SDA_LINE_SIGNAL_LEVEL = 0 with the bus logic IDLE means a
> target is holding SDA: go to the H7 recovery ladder. The state and type codes also tell you
> exactly where a stuck transfer stopped.

#### 7.7.7.4 Controller Error Counters (MX_ERROR_COUNTERS) (+ 0x10)

| Bits | Field | Meaning |
|---|---|---|
| 31:8 | – | reserved |
| 7:0 | **CE2_ERROR_COUNT** | count of **CE2** errors (NACK of 7E → Exit + STOP). **Clears on read.** |

#### 7.7.7.5 Scheduled Commands Debug (SCHED_CMDS_DEBUG) (+ 0x14)

| Bits | Field | Meaning |
|---|---|---|
| 31:22 | – | reserved |
| 21 | **ERR_OCCURRED** | 1 = the fields below describe an error |
| 20:16 | **TICK_INTERVAL** | ERR_TYPE 0: the interval in which the failing command ran; ERR_TYPE 1: the interval that was **missed** |
| 15:8 | **ENTITY_ID** | HT1: entry 0–15; HT2: **target** slot 0–15; HT3: Transfer Descriptor index 0–255; HT0: implementer-defined |
| 7 | **ERR_TYPE** | 0 = command execution error, 1 = **missed tick** |
| 6:4 | **INST_ID** | HT2/HT3 instance ID (HT1 has none) |
| 3:0 | **SCHED_HANDLER** | handler type of the instance |

### 7.7.8 Scheduled Commands for Handler Type 1 (ID = 0x0D)

**Structure:** SCHEDULE_CAPABILITIES (+0x04), SCHEDULE_TABLE_LAYOUT (+0x08), SCHEDULE_CONFIG
(+0x0C), all at fixed offsets, then an **array of Schedule Table Entries**, each = **MASK + CONFIG
+ one Command Descriptor** (+ optional implementer extras). Up to 16 entries. The format is set by
SCHED_HANDLER; the text assumes handler **0x1** (one 2-DWORD command per entry).

**Example layout (entries start at +0x10, 4 DWORDs each):**

| Offset | Register |
|---|---|
| +0x10 / +0x14 | SCHEDULE_TABLE_0_MASK / _CONFIG |
| +0x18 / +0x1C | entry 0 Command Descriptor DW0 / DW1 |
| +0x20 / +0x24 | entry 1 MASK / CONFIG |
| +0x28 / +0x2C | entry 1 Command DW0 / DW1 |

Options: up to 16 entries; entries may start later (ENTRY_BASE_OFFSET > 2) to leave room for extra
configuration; entries may be larger (ENTRY_SIZE) for per-entry extras, which come **after** the
command DWORDs (the required registers keep their relative offsets).

#### 7.7.8.1 Schedule Capabilities (SCHEDULE_CAPABILITIES) (+ 0x04)

| Bits | Field | Meaning |
|---|---|---|
| 31:24 | **MAX_N_TICKS** | maximum N for "every N-th opportunity", 0-based (1 → N ≤ 2, 4 → N ≤ 5); **0 = not supported** |
| 23:20 | **MAX_COUNT** | table entries **− 1** (0 → 1 entry … 15 → 16) |
| 19:0 | **CLOCK_RESOLUTION** | scheduler clock ticks **per 1 ms** (0–1 048 575) |

#### 7.7.8.2 Schedule Table Layout (SCHEDULE_TABLE_LAYOUT) (+ 0x08)

| Bits | Field | Meaning |
|---|---|---|
| 31:28 | **SCHED_HANDLER** | **0x1** = each entry holds one 2-DWORD command; other values for other types or reserved |
| 27:16 | – | reserved |
| 15 | **NTH_TICK_SUPPORTED** | 1 = each entry's N_TICKS is implemented |
| 14:12 | – | reserved |
| 11:8 | **ENTRY_SIZE** | **entry size = 2 × (value + 1) DWORDs**: 1 → 4 DW (the minimum with one command), … 5 → 12 DW; 0 reserved |
| 7:0 | **ENTRY_BASE_OFFSET** | where the entry array starts, **in DWORDs relative to this register**: 2 → structure offset **0x10** (right after SCHEDULE_CONFIG). Valid 2–255. |

#### 7.7.8.3 Schedule Configuration (SCHEDULE_CONFIG) (+ 0x0C)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31 | **R/S** | R/W | 1 = run, 0 = stopped. **Modify the table only while stopped.** Cleared by a global abort. |
| 30:24 | – | | reserved |
| 23:20 | **COUNT** | R/W | active entries **− 1** (≤ MAX_COUNT) |
| 19:0 | **TICK_TIME** | R/W | scheduler clocks per tick (**= CLOCK_RESOLUTION → 1 ms**) |

#### 7.7.8.4 Schedule Table Entry Mask (SCHEDULE_TABLE_##_MASK) (+ offset P varies)

DWORD offset in the structure = **2 + ENTRY_BASE_OFFSET + entry_size_DW × index** (0x10 for entry 0
when the base is 2). **SCHEDULE_MASK [31:0]** (R/W): bit i = run in tick interval i. 0 = entry
disabled. Bits beyond the supported horizon are read-only 0.

#### 7.7.8.5 Schedule Table Entry Config (SCHEDULE_TABLE_##_CONFIG) (P + 0x4)

DWORD offset **3 + ENTRY_BASE_OFFSET + size × index** (0x14 for entry 0).

| Bits | Field | Meaning |
|---|---|---|
| 31:8 | – | reserved |
| 7:0 | **N_TICKS** | **N − 1** (0 → every horizon; 4 → every 5th). With N > 1, the schedule is **treated as empty for N − 1 horizons**. Only if NTH_TICK_SUPPORTED. |

#### 7.7.8.6 Schedule Table Entry Command Descriptor (SCHEDULE_TABLE_##_COMMAND) (P + 0x8, etc.)

At entry DWORDs **E+2 (DW0, bits 31:0)** and **E+3 (DW1, bits 63:32)**: one Command Descriptor in
the CMD_SIZE format (H11 §8.4). That's 0x18/0x1C for entry 0. (The text calls this "handler method
0x0" in one place; it means 0x1.)

**Results:** after each command, an **IBI Status Descriptor** (H11 §8.6.5) + data chunks:

- **STATUS_TYPE = 010**;
- **ERROR** = 0 OK / 1 error. On error the controller may continue with later entries, or stop and
  raise **HC_INTERNAL_ERR_STAT**;
- **IBI_ID**: bits[11:8] = **entry index**, bits[15:12] = 0 (= Handler Type 1).

### 7.7.9 Scheduled Commands for Handler Type 2 (ID = 0x0E)

**Structure:** CAPABILITIES (+0x04), **SCHEDULE_LAYOUT** (+0x08), CONFIG (+0x0C), then
**SCHEDULE_SEQ_MASK**, **SCHEDULE_SEQ_CONFIG**, **SCHEDULE_SEQ_TARGETS_00…03** (1–4 registers, 4
targets each), then the **SCHEDULE_SEQ_COMMAND_##** array (**2–8** commands).

**Example layout:**

| Offset | Register |
|---|---|
| +0x10 | SCHEDULE_SEQ_MASK |
| +0x14 | SCHEDULE_SEQ_CONFIG (TARGET_MASK, IBI_RING_BUNDLE, N_TICKS) |
| +0x18 … +0x24 | SCHEDULE_SEQ_TARGETS_00 … _03 (targets 0–15; 01–03 optional) |
| +0x28 / +0x2C | SCHEDULE_SEQ_COMMAND_00 DW0 / DW1 |
| +0x30 / +0x34 | SCHEDULE_SEQ_COMMAND_01 DW0 / DW1 |

Fewer target registers → the missing ones read 0, **the layout doesn't move** (commands still at
+0x28), and the matching TARGET_MASK bits are read-only 0. The sequence block may start later
(SEQ_BASE_OFFSET > 2).

#### 7.7.9.1 Schedule Capabilities (SCHEDULE_CAPABILITIES) (+ 0x04)

**MAX_N_TICKS [31:24]**, reserved [23:20], **CLOCK_RESOLUTION [19:0]**, as in §7.7.8.1 (no
MAX_COUNT).

#### 7.7.9.2 Schedule Layout (SCHEDULE_LAYOUT) (+ 0x08)

| Bits | Field | Meaning |
|---|---|---|
| 31:28 | **SCHED_HANDLER** | **0x2** = one command sequence |
| 27:25 | **HT2_INST_ID** | instance ID 0–7, **unique across all HT2 and HT3 structures** |
| 24:16 | – | reserved |
| 15 | **NTH_TICK_SUPPORTED** | N_TICKS in SCHEDULE_SEQ_CONFIG is implemented |
| 14:12 | – | reserved |
| 11:8 | **CMD_SEQ_LENGTH** | number of command slots = **2 + value** (0 → 2 … 6 → 8) |
| 7:0 | **SEQ_BASE_OFFSET** | start of the sequence registers, in DWORDs from this register (2 → +0x10) |

#### 7.7.9.3 Schedule Configuration (SCHEDULE_CONFIG) (+ 0x0C)

**R/S [31]** (modify only while stopped), reserved [30:20], **TICK_TIME [19:0]**.

#### 7.7.9.4 Schedule Sequence Mask (SCHEDULE_SEQ_MASK) (+ offset P varies)

At DWORD **2 + SEQ_BASE_OFFSET** (this is "P"). **SCHEDULE_MASK [31:0]**: the tick intervals that
start a run over all valid targets.

#### 7.7.9.5 Schedule Sequence Config (SCHEDULE_SEQ_CONFIG) (P + 0x4)

| Bits | Field | Meaning |
|---|---|---|
| 31:16 | **TARGET_MASK** | bit (16 + n) = target slot n valid: [19:16] → TARGETS_00 (slots 0–3), [23:20] → _01, [27:24] → _02, [31:28] → _03. Bits for absent registers are read-only 0. |
| 15:13 | **IBI_RING_BUNDLE** | (DMA) bundle whose IBI ring gets the results (0–7, must be valid) |
| 12:8 | – | reserved |
| 7:0 | **N_TICKS** | N − 1, as above |

#### 7.7.9.6 Schedule Sequence Targets (SCHEDULE_SEQ_TARGETS_##) (P + 0x8, etc.)

At DWORDs **4–7 + SEQ_BASE_OFFSET**. Each has four 7-bit fields (bit 7 of each byte reserved):

| Bits | Field | Slot (for _00/_01/_02/_03) |
|---|---|---|
| 30:24 | **TARGET_D** | 3 / 7 / 11 / 15 |
| 22:16 | **TARGET_C** | 2 / 6 / 10 / 14 |
| 14:8 | **TARGET_B** | 1 / 5 / 9 / 13 |
| 6:0 | **TARGET_A** | 0 / 4 / 8 / 12 |

**With Command Format 1:** the low 5 bits are the **DAT index** (upper bits reserved). **With Format
2:** the **target address** (0 is invalid). **_00 is required**; _01–_03 optional.

#### 7.7.9.7 Schedule Sequence Command Descriptor (SCHEDULE_SEQ_COMMAND_##) (P + 0x18, etc.)

At DWORDs **8 + SEQ_BASE_OFFSET** onward, two per command (0x28 for the first with base 2). Each slot
holds:

- a valid **Regular or Immediate** Transfer Command whose **target field is 0x0 for broadcast CCCs**,
  or **0x1 otherwise**: a placeholder that the controller **replaces with each iteration's target**;
  or
- **CMD_ATTR = 0x7** = **end of sequence**.

**Internal Control commands aren't supported here.**

**Execution:** for each valid target, run the commands in order until the end, an error, or an
end-marker. After **each** command, an IBI Status Descriptor + chunks:

- **STATUS_TYPE = 010**; **ERROR** 0/1. On error, **the rest of the sequence for that target is
  skipped**; move to the next target, or stop and raise HC_INTERNAL_ERR_STAT;
- **IBI_ID**: bits[11:8] = **command index**, **bit 12 = 1**, bits[15:13] = **HT2_INST_ID**.

### 7.7.10 Scheduled Commands for Handler Type 3 (ID = 0x0F)

**Structure:** CAPABILITIES, **SCHEDULE_LAYOUT**, CONFIG, then **SCHEDULE_BUF_MASK**,
**SCHEDULE_BUF_CONFIG**, **SCHEDULE_BUF_DESCR**, **SCHEDULE_BUF_BASE_LO/HI**, which describe a
**Schedule Buffer of Transfer Descriptors in host memory** (SG supported implicitly).

| Offset (base 2) | Register |
|---|---|
| +0x10 | SCHEDULE_BUF_MASK |
| +0x14 | SCHEDULE_BUF_CONFIG |
| +0x18 | SCHEDULE_BUF_DESCR |
| +0x1C / +0x20 | SCHEDULE_BUF_BASE_LO / _HI |

#### 7.7.10.1 Schedule Capabilities (SCHEDULE_CAPABILITIES) (+ 0x04)

**MAX_N_TICKS [31:24]**, **CLOCK_RESOLUTION [19:0]**, as before.

#### 7.7.10.2 Schedule Layout (SCHEDULE_LAYOUT) (+ 0x08)

| Bits | Field | Meaning |
|---|---|---|
| 31:28 | **SCHED_HANDLER** | **0x3** = a schedule buffer of Transfer Descriptors |
| 27:25 | **HT3_INST_ID** | unique 0–7 (shared space with HT2) |
| 24:16 | – | reserved |
| 15 | **NTH_TICK_SUPPORTED** | N_TICKS in SCHEDULE_BUF_CONFIG is implemented |
| 14:8 | – | reserved |
| 7:0 | **BUF_BASE_OFFSET** | DWORDs from this register to SCHEDULE_BUF_MASK (2 → +0x10) |

#### 7.7.10.3 Schedule Configuration (SCHEDULE_CONFIG) (+ 0x0C)

**R/S [31]**: modify the registers **or the buffer contents in memory** only while stopped (unless a
field says otherwise). Running is also blocked while EXECUTED is set (below). **TICK_TIME [19:0].**

#### 7.7.10.4 Schedule Buffer Mask (SCHEDULE_BUF_MASK) (+ offset varies)

At DWORD **2 + BUF_BASE_OFFSET** ("P"). **SCHEDULE_MASK [31:0]**.

#### 7.7.10.5 Schedule Buffer Config (SCHEDULE_BUF_CONFIG) (P + 0x4)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31:24 | **TRANSFER_COUNT** | R (volatile) | Transfer Descriptors executed in the last run (0 = not yet run). Reset to 0 when EXECUTED is cleared. **Always 0 if RESPONSE_STEERING = 0.** |
| 23 | **RESPONSE_STEERING** | R/W | **0 = read data as IBI status + chunks** (IBI queue in PIO, the IBI_RING_BUNDLE ring in DMA); **1 = read data into each descriptor's data buffer** (the host pre-allocates) |
| 22 | **EXECUTED** | **R/W1C** | (only with steering = 1) **set after a run**: "consume the data and re-arm the buffers". **While set, the buffer won't run again.** W1C to resume; allowed even while R/S = 1. |
| 21:16 | – | | reserved |
| 15:13 | **IBI_RING_BUNDLE** | R/W | (DMA) bundle for IBI-style results |
| 12:8 | – | | reserved |
| 7:0 | **N_TICKS** | R/W | N − 1 |

#### 7.7.10.6 Schedule Buffer Descriptor (SCHEDULE_BUF_DESCR) (P + 0x8)

Like the Data Buffer Descriptor of H11 §8.3.1:

| Bits | Field | Meaning |
|---|---|---|
| 31 | **BLP** | 0 = BUFFER (the base pointer is the buffer); 1 = LIST (the base pointer is an array of Memory Descriptors) |
| 30:16 | – | reserved |
| 15:0 | **BLOCK_SIZE / LIST_SIZE** | BLP = 0: **bytes** in the buffer (non-zero); BLP = 1: **entries** in the SG list. With SG, all blocks except the last must be DWORD multiples (the controller pads the last). |

#### 7.7.10.7 Schedule Buffer Base Address Low (SCHEDULE_BUF_BASE_LO) (P + 0xC)

**BASE_LO [31:0]**: DWORD-aligned low 32 bits.

#### 7.7.10.8 Schedule Buffer Base Address High (SCHEDULE_BUF_BASE_HI) (P + 0x10)

**BASE_HI [31:0]**.

#### 7.7.10.9 Transfer Descriptors in Schedule Buffer

- **Up to 255 Transfer Descriptors**, the same size as **CR_SETUP.XFER_STRUCT_SIZE**: DW0–1 = Command
  Descriptor, DW2 = Data Buffer Descriptor fields, DW3–4 = data buffer pointer (H11 §8.3).
- Each slot: a valid **Regular or Immediate** command, or **CMD_ATTR = 0x7 = end of buffer**. **No
  Internal Control.**
- **Execution:** from the first descriptor until the end of the valid ones, an error, or the end
  marker. **Not run while RESPONSE_STEERING = 1 and EXECUTED = 1** (unconsumed data).
- **Results (steering = 0 only):** an IBI Status Descriptor (+ chunks) per command: **STATUS_TYPE =
  010**, **ERROR** 0/1. **On error: stop the whole buffer and raise HC_INTERNAL_ERR_STAT.**
  **IBI_ID**: **bit 12 = 1**, bits[15:13] = **HT3_INST_ID**. (Steering = 1: data goes into each data
  buffer.)
- **Backpressure:** a long buffer can generate many status descriptors. If the IBI queue or ring
  fills, the controller **stalls the buffer**; a stall that becomes a timeout **stops** it and is
  reported via **HC_WARN_CMD_SEQ_STALL_STAT / HC_ERR_CMD_SEQ_TIMEOUT_STAT**.
- At the end, with steering = 1: **set EXECUTED** and don't run again until it's cleared.

> **Spec slip.** §7.7.10.9 repeats Type 2's rule ("target field 0x1, because the controller
> substitutes the target per iteration"), but Type 3 has **no target list and no
> iterations**. Each Transfer Descriptor in a schedule buffer should carry its **real**
> DEV_INDEX (or address), as on a command ring. Check your implementation's documentation.

### 7.7.11 Standby Controller Mode (ID = 0x12)

Capabilities, configuration and control of the **Secondary Controller Logic** (H9).

- **R/cW fields** are writable **only while the secondary logic is disabled**
  (STBY_CR_ENABLE_INIT = 00). Many of them are values the active controller reads (BCR, DCR, PID,
  addresses, capabilities), which form a **contract**. The controller **blocks writes** to them while
  enabled; changing them normally means re-joining the bus.
- Some read-only fields are updated by the secondary logic as bus activity happens (received CCCs,
  defining bytes).

| Offset | +0x0 | +0x4 | +0x8 | +0xC |
|---|---|---|---|---|
| M+0x00 | EXTCAP_HEADER | STBY_CR_CONTROL | STBY_CR_DEVICE_ADDR | STBY_CR_CAPABILITIES |
| M+0x10 | – | STBY_CR_STATUS | STBY_CR_DEVICE_CHAR | STBY_CR_DEVICE_PID_LO |
| M+0x20 | STBY_CR_INTR_STATUS | – | STBY_CR_INTR_SIGNAL_ENABLE | STBY_CR_INTR_FORCE |
| M+0x30 | STBY_CR_CCC_CONFIG_GETCAPS | STBY_CR_CCC_CONFIG_RSTACT_PARAMS | – | – |

#### 7.7.11.1 Standby Controller Control (STBY_CR_CONTROL) (+ 0x04)

| Bits | Field | Access | Reset | Meaning |
|---|---|---|---|---|
| 31:30 | **STBY_CR_ENABLE_INIT** | R/W | 0 | **00 DISABLED**; **01 ACM_INIT** (enabled, start active); **10 SCM_RUNNING** (enabled, start in standby); **11 SCM_HOT_JOIN** (enabled, Hot-Join to get a DA first; reads back 10 after the first HJ) |
| 29:21 | – | | | reserved |
| 20 | **RSTACT_DEFBYTE_02** | R/W | 0 | 1 = ACK RSTACT DB **0x02 (whole-target reset)** and raise **STBY_CR_OP_RSTACT_STAT**, so the driver can handle a "full chip reset" request; 0 = don't ACK DB 0x02 |
| 19:16 | – | | | reserved |
| 15 | **DAA_ENTDAA_ENABLE** | R/cW | 0 | answer ENTDAA (must be supported) |
| 14 | **DAA_SETDASA_ENABLE** | R/cW | 0 | answer SETDASA |
| 13 | **DAA_SETAASA_ENABLE** | R/cW | 0 | answer SETAASA. **At least one must be enabled** when joining in standby. |
| 12 | **TARGET_XACT_ENABLE** | R/cW | 1 | Target Transaction Interface servicing available to software (change only while disabled) |
| 11 | – | | | reserved |
| 10:8 | **BCAST_CCC_IBI_RING** | R/W | 0 | (DMA) bundle whose IBI ring captures broadcast CCCs (DEFTGTS/DEFGRPA) |
| 7:6 | – | | | reserved |
| 5 | **CR_REQUEST_SEND** | W | 0 | write 1 = send a **Simple CRR** (if supported; otherwise no effect) |
| 4 | **HANDOFF_DEEP_SLEEP** | R/W (sticky) | 0 | report "back from deep sleep" (GETSTATUS PRECR bit 0). **Software can set but not clear it**; it clears on accepting the role, on a received DEFTGTS, or on reset. |
| 3 | **PRIME_ACCEPT_GETACCCR** | R/W (or R) | 1 | prime to accept the role back after handing it away (latched by the special command). May be read-only (always primed) on minimal implementations. |
| 2 | **ACR_FSM_OP_SELECT** | R/W (or R/cW) | 1 | **direction vector.** Active: **0 = HANDOFF_READY_SEND** (special GETACCCR command allowed), **1 = BUS_OWNER**. Standby: **0 = NOT_BUS_OWNER** (refuse the role), **1 = HANDOFF_READY_RECV** (accept GETACCCR). Read it together with AC_CURRENT_OWN. |
| 1 | **HANDOFF_DELAY_NACK** | R/W1C | 0 | **set by hardware on receiving DEFTGTS/DEFGRPA**; while set, GETACCCR is NACKed and GETSTATUS(PRECR) reports busy. **W1C after processing.** |
| 0 | **PENDING_RX_NACK** | R/W1C | 0 | set on other unprocessed incoming writes (TTI); while set, GETACCCR is NACKed. W1C after consuming. |

#### 7.7.11.2 Standby Controller Device Address (STBY_CR_DEVICE_ADDR) (+ 0x08)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31 | **DYNAMIC_ADDR_VALID** | R | DA valid. Set by hardware when the active controller assigns it. Also visible (and writable only in active mode) through CONTROLLER_DEVICE_ADDR. |
| 30:23 | – | | reserved |
| 22:16 | **DYNAMIC_ADDR** | R | the DA used as a target/secondary: from ENTDAA, SETDASA/SETAASA or SETNEWDA |
| 15 | **STATIC_ADDR_VALID** | R/cW | 1 = STATIC_ADDR valid: may answer SETDASA/SETAASA; 0 = only ENTDAA (if enabled) |
| 14:7 | – | | reserved |
| 6:0 | **STATIC_ADDR** | R/cW | static address for SETDASA/SETAASA (the primary must know it out of band) |

Use only in standby. **ENTDAA is the recommended method.**

#### 7.7.11.3 Standby Controller Capabilities (STBY_CR_CAPABILITIES) (+ 0x0C)

| Bit | Field | Meaning |
|---|---|---|
| 31:16 | – | reserved |
| 15 | **DAA_ENTDAA_SUPPORT** | ENTDAA supported |
| 14 | **DAA_SETDASA_SUPPORT** | SETDASA supported |
| 13 | **DAA_SETAASA_SUPPORT** | SETAASA supported |
| 12 | **TARGET_XACT_SUPPORT** | a Target Transaction Interface exists (through a vendor extended capability) |
| 11:6 | – | reserved |
| 5 | **SIMPLE_CRR_SUPPORT** | Simple CRR supported (**should be 1**) |
| 4:0 | – | reserved |

To join as a secondary, **at least one DAA method** must be supported (also needed to re-acquire a DA
after RSTDAA). **ENTDAA support implies Hot-Join support.**

#### 7.7.11.4 Standby Controller Status (STBY_CR_STATUS) (+ 0x14)

| Bits | Field | Meaning |
|---|---|---|
| 31:9 | – | reserved |
| 8 | **HJ_REQ_STATUS** | 1 = a Hot-Join was emitted (after ENABLE_INIT = 11) |
| 7:5 | **SIMPLE_CRR_STATUS** | **000** none; **001** pending (waiting for Bus Available); **010** sent, NACKed; **011** sent, NACKed **plus DISEC (DISCR)**; **100** sent, **ACKed**; others reserved |
| 4:3 | – | reserved |
| 2 | **AC_CURRENT_OWN** | mirror of PRESENT_STATE.AC_CURRENT_OWN |
| 1:0 | – | reserved |

#### 7.7.11.5 Standby Controller Device Characteristics (STBY_CR_DEVICE_CHAR) (+ 0x18)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31:29 | **BCR_FIXED** | R | **BCR[7:5] = 011** (controller-capable, advanced capabilities), fixed by I3C v1.1.1+ |
| 28:24 | **BCR_VAR** | R/cW | BCR[4:0] (virtual target, offline capable, IBI payload, IBI capable, max data speed limit) |
| 23:16 | **DCR** | R/cW | DCR (the text says "holds the BCR" here: a typo) |
| 15:1 | **PID_HI** | R/cW | **PID[47:33]** |
| 0 | – | | reserved. **PID[32] is always returned as 0.** |

These answer GETBCR, GETDCR and GETPID, and the ENTDAA payload.

#### 7.7.11.6 Standby Controller Device PID Low (STBY_CR_DEVICE_PID_LO) (+ 0x1C)

**PID_LO [31:0]** (R/cW) = **PID[31:0]**.

#### 7.7.11.7 Standby Controller Interrupt Status (STBY_CR_INTR_STATUS) (+ 0x20)

Reported only when relevant (preparing to hand off, operating in standby, preparing to accept, or
after a CE3 reclaim), **not** during ordinary active operation. W1C for original sources.

| Bit | Field | Meaning |
|---|---|---|
| 31:20 | – | reserved |
| 19 | **CCC_FATAL_RSTDAA_ERR_STAT** | RSTDAA received but the DA couldn't be reset or re-acquired (no DAA support) |
| 18 | **CCC_UNHANDLED_NACK_STAT** | a direct CCC was NACKed because it isn't supported |
| 17 | **CCC_PARAM_MODIFIED_STAT** | a SET CCC was auto-handled and changed a target parameter (other than the DA) |
| 16 | **STBY_CR_OP_RSTACT_STAT** | RSTACT + Target Reset Pattern received |
| 15 | – | reserved |
| 14 | **STBY_CR_ACCEPT_ERR_STAT** | accepting the role failed (e.g. Sr + 7E instead of STOP) |
| 13 | **STBY_CR_ACCEPT_OK_STAT** | role accepted; **now active** |
| 12 | **STBY_CR_ACCEPT_NACKED_STAT** | GETACCCR NACKed (not ready) |
| 11 | **STBY_CR_DYN_ADDR_STAT** | DA or its valid bit changed (assigned, SETNEWDA, RSTDAA) |
| 10 | **CRR_RESPONSE_STAT** | the active controller responded to a Simple CRR |
| 9:4 | – | reserved |
| 3 | **ACR_HANDOFF_ERR_M3_STAT** | CE3 after a handoff; **back to active** |
| 2 | **ACR_HANDOFF_ERR_FAIL_STAT** | handoff failed (NACK, parity, DA mismatch) |
| 1 | **ACR_HANDOFF_OK_PRIMED_STAT** | handoff OK, primed to accept the role back |
| 0 | **ACR_HANDOFF_OK_REMAIN_STAT** | handoff OK, not primed |

#### 7.7.11.8 Standby Controller Interrupt Signal Enable (STBY_CR_INTR_SIGNAL_ENABLE) (+ 0x28)

The same positions, **_SIGNAL_EN** (R/W). **Resets: bits 19 and 18 = 1** (fatal RSTDAA and unhandled
NACK are signalled by default); the others 0. (No separate status-enable register: status bits are
always latched while the register is active.)

#### 7.7.11.9 Standby Controller Interrupt Force (STBY_CR_INTR_FORCE) (+ 0x2C)

**_FORCE** (W) for bits 19–16 and 14–10. (The table lists no force bits for 3:0.)

#### 7.7.11.10 Standby Controller CCC Auto-Response Config Get Capabilities (STBY_CR_CCC_CONFIG_GETCAPS) (+ 0x30)

The data for auto-answering **GETCAPS format 2 / CRCAPS** (B9 §4.3.7.3.19).

| Bits | Field | Meaning |
|---|---|---|
| 31:16 | – | reserved |
| 15:12 | – | CRCAP2[7:4], reserved |
| 11:8 | **F2_CRCAP2_DEV_INTERACT** (R/cW or R) | **CRCAP2[3:0]**: device-interaction capabilities as active controller |
| 7:3 | – | CRCAP1[7:3], reserved |
| 2:0 | **F2_CRCAP1_BUS_CONFIG** (R/cW or R) | **CRCAP1[2:0]**: bus-configuration capabilities as active controller (DAA, group management, ML…) |

#### 7.7.11.11 Standby Controller CCC Auto-Response Config Target Reset Action (STBY_CR_CCC_CONFIG_RSTACT_PARAMS) (+ 0x34)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31 | **RESET_DYNAMIC_ADDR** | R/cW or R, reset 1 | 1 = **clear the DA** after a Target Reset Pattern that followed RSTACT **DB 0x01** (peripheral reset) to this device. Needs a DAA method (e.g. ENTDAA enabled). If ACR_FSM_OP_SELECT = 1, **readiness to accept the role is revoked** by this reset. |
| 30:24 | – | R/W | reserved |
| 23:16 | **RESET_TIME_TARGET** | R/cW | returned for **direct GET RSTACT DB 0x82** (time to reset the whole target) |
| 15:8 | **RESET_TIME_PERIPHERAL** | R/cW | returned for **DB 0x81** (time to reset the peripheral) |
| 7:0 | **RST_ACTION** | R | the defining byte of the **last direct SET RSTACT** received |

### 7.7.12 Target-Specific (ID = 0xB0…0xBF)

Reserved for future versions of the specification.

### 7.7.13 Vendor-Specific Extended Capabilities (ID = 0xC0…0xCF)

Vendor-defined; not specified. (Things like DMA engine configuration, the Target Transaction
Interface, alternative arbitration or priority schemes, and custom CCC handlers all belong here.)

## Check yourself

1. An extended capability walk reads header 0x0000_0601. What's the capability and where's the next
   header?
2. CREDIT_MAX_SIZE = 5 and CREDIT_BYTE_COUNT = 3. What's the maximum credit, and how many bytes does
   one credit buy?
3. In an HT2 structure with SEQ_BASE_OFFSET = 2, where are SCHEDULE_SEQ_TARGETS_01 and
   SCHEDULE_SEQ_COMMAND_02 DW1?
4. Why are standby BCR, DCR and PID fields R/cW rather than R/W?
