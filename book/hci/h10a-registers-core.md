# H10 · Register interface: conventions, map and core registers

MIPI I3C HCI v1.2 §7–§7.4. How the register set is organised, access conventions, PCI
identification, the section map, and every field of the **Capability & Operation**
registers at BASE + 0x00…0x7C. Later parts cover PIO registers (H10b), ring headers
(H10c) and extended capabilities (H10d).

## 7 Register Interface

- **Mandatory:** the **Capabilities and Operation** registers (§7.3.1), plus **either** the PIO
  section **or** the Ring Headers section, for data transfer.
- With both modes present, the driver **selects one** and **doesn't touch the other mode's
  registers**.
- **DAT and DCT** live either **in the register map** or in **host memory** (the driver then
  allocates them and programs **DEV_CTX_BASE_LO/HI**).
- Vendor registers belong in **vendor extended capabilities** (§7.7).
- **Reserved:** the controller ignores writes; the **driver writes 0**; reads return 0.
- **Byte, word and DWORD accesses** must all work on every register.

### 7.1 Register Memory Access Conventions

| Symbol | Meaning |
|---|---|
| **R** | read-only |
| **R/W** | read/write |
| **R/cW** | read, **conditional** write (depends on mode or state, e.g. MODE_SELECTOR only while disabled) |
| **R/W1C** | read; **write 1 to clear** (back to default) |
| **W** | write-only; reads return 0 |

"IMPL" as a reset value = implementation-defined.

### 7.2 PCI Configuration Registers

A PCI(e) HCI controller identifies itself with **Base Class 0x0C (serial bus), Sub Class 0x0A,
Programming Interface 0x00**. **BAR0** maps the HCI register map (H12 §9.2.1.1).

### 7.3 Register Map

**Sections:**

| Section | What it holds | Located by |
|---|---|---|
| **Capability & Operational** | capabilities, controls, state, **pointers to all other sections** | **fixed offsets from BASE (the only static ones)** |
| **DAT** | static/dynamic addresses and per-device configuration, **filled by software**. **Commands use a DAT index**, and the controller takes the address from that entry. | DAT_SECTION_OFFSET |
| **DCT** | **transient**: PID, DCR, BCR and assigned DA captured during **ENTDAA** | DCT_SECTION_OFFSET |
| Device Context (optional) | DAT and/or DCT in host memory | DEV_CTX_BASE_LO/HI |
| **Ring Headers** | preamble + one header per bundle (DMA) | RING_HEADERS_SECTION_OFFSET |
| **PIO** | queue ports, thresholds, sizes, PIO interrupts | PIO_SECTION_OFFSET |
| **Extended Capabilities** | linked list of optional and vendor structures | EXT_CAPS_SECTION_OFFSET |

**Software must read the section offsets before accessing anything outside the
Capability/Operational block.** Anything beyond the spec goes in vendor extended capabilities.

DAT/DCT are logically structures but are best implemented as registers. A DMA-capable
controller says whether they're registers or **Device Context** in driver memory. With several
**bus controller instances** (§7.7.4), most sections exist **per instance**.

#### 7.3.1 Capabilities and Operation Registers

- Offsets are relative to **the current bus controller instance's base**. **Instance 0's base is
  0x0.** Others come from the **Multi-Bus Instance** extended capability.
- The other sections can sit at any offset, given by: **DAT_SECTION_OFFSET**,
  **DCT_SECTION_OFFSET** (registers or memory), **RING_HEADERS_SECTION_OFFSET** (if DMA),
  **PIO_SECTION_OFFSET** (if PIO), **EXT_CAPS_SECTION_OFFSET** (head of the list).
- The layout is tied to **HCI_VERSION**. Vendor registers may be added.
- This block covers active-controller use. Standby (secondary) use adds extended capabilities
  (§7.7.11).

| Offset | +0x0 | +0x4 | +0x8 | +0xC |
|---|---|---|---|---|
| 0x00 | HCI_VERSION | HC_CONTROL | CONTROLLER_DEVICE_ADDR | HC_CAPABILITIES |
| 0x10 | RESET_CONTROL | PRESENT_STATE | – | – |
| 0x20 | INTR_STATUS | INTR_STATUS_ENABLE | INTR_SIGNAL_ENABLE | INTR_FORCE |
| 0x30 | DAT_SECTION_OFFSET | DCT_SECTION_OFFSET | RING_HEADERS_SECTION_OFFSET | PIO_SECTION_OFFSET |
| 0x40 | EXT_CAPS_SECTION_OFFSET | – | – | INT_CTRL_CMDS_EN |
| 0x50 | – | – | IBI_NOTIFY_CTRL | IBI_DATA_ABORT_CTRL |
| 0x60 | DEV_CTX_BASE_LO | DEV_CTX_BASE_HI | DEV_CTX_SG | – |
| 0x70 | – | – | – | – |

#### 7.3.2 Extended Capabilities Registers

- A **contiguous** block treated as a **linked list** of structures. Mostly optional, but some
  optional features **require** their structure. Future **HCI Feature Specifications** may add
  more.
- Each structure: **length in DWORDs** + **Capability ID**. **Its first register is always
  EXTCAP_HEADER.**
- **End of list:** an EXTCAP_HEADER with **CAP_ID 0x00, length 1**.
- Offsets are relative to EXT_CAPS_SECTION_OFFSET.
- Most IDs may appear **once**; some may appear several times.

```
EXT_CAPS_SECTION_OFFSET ─► [ID a | len 4][…3 DW…] ─► [ID b | len 6][…5 DW…] ─► [ID 0x00 | len 1]  (end)
```

#### 7.3.3 DAT and DCT Registers

- **In registers:** **DW0 first** (lowest address), entries contiguous. Example (2-DWORD DAT
  entries at 0x400): entry 0 DW0 @0x400 (type, static address…), DW1 @0x404 (Auto-Command);
  entry 1 @0x408/0x40C.
- **In driver memory:**

| What's in memory | Layout |
|---|---|
| DAT only | entry n at **n × 8** (2 DWORDs each), for TABLE_SIZE entries |
| DCT only | entry n at **n × 16** (4 DWORDs each) |
| both | DAT from 0, then **DCT from DAT.TABLE_SIZE × 8** |

- **TABLE_SIZE is read-only to software**: the controller decides how many entries it expects.

#### 7.3.4 Ring Headers Registers

Required if DMA is implemented.

**Preamble:** 0x00 **RHS_CONTROL**, 0x04–0x20 **RH0_OFFSET … RH7_OFFSET**.

**Per header:**

| Offset | +0x0 | +0x4 | +0x8 | +0xC |
|---|---|---|---|---|
| 0x00 | CR_SETUP | IBI_SETUP | CHUNK_CONTROL | – |
| 0x10 | RH_INTR_STATUS | RH_INTR_STATUS_ENABLE | RH_INTR_SIGNAL_ENABLE | RH_INTR_FORCE |
| 0x20 | RH_STATUS | RH_CONTROL | RH_OPERATION1 | RH_OPERATION2 |
| 0x30 | RH_CMD_RING_BASE_LO | …_HI | RH_RESP_RING_BASE_LO | …_HI |
| 0x40 | RH_IBI_STATUS_RING_BASE_LO | …_HI | RH_IBI_DATA_RING_BASE_LO | …_HI |
| 0x50 | RH_CMD_RING_SG | RH_RESP_RING_SG | RH_IBI_STATUS_RING_SG | RH_IBI_DATA_RING_SG |

#### 7.3.5 Programmable I/O Registers

Required if PIO is implemented: one queue each for commands, transfer data, responses and IBIs.

| Offset | +0x0 | +0x4 | +0x8 | +0xC |
|---|---|---|---|---|
| 0x00 | COMMAND_QUEUE_PORT | RESPONSE_QUEUE_PORT | XFER_DATA_PORT | IBI_PORT |
| 0x10 | QUEUE_THLD_CTRL | DATA_BUFFER_THLD_CTRL | QUEUE_SIZE | ALT_QUEUE_SIZE |
| 0x20 | PIO_INTR_STATUS | PIO_INTR_STATUS_ENABLE | PIO_INTR_SIGNAL_ENABLE | PIO_INTR_FORCE |
| 0x30 | PIO_CONTROL (see H10b) | – | – | – |

## 7.4 Host Controller Capability & Operations Registers

BASE + 0x00 … 0x7C of each bus controller instance.

### 7.4.1 HCI Version (HCI_VERSION) (BASE + 0x0)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31:0 | VERSION | R | 4-bit binary-coded digits: **0x100 = v1.0, 0x110 = v1.1, 0x120 = v1.2**, 0x200 = v2.0. The low 8 bits are minor + revision; versions may be skipped. **This register's definition never changes.** |

### 7.4.2 Host Controller Control (HC_CONTROL) (BASE + 0x4)

| Bit | Field | Access | Reset | Meaning |
|---|---|---|---|---|
| 31 | **BUS_ENABLE** | R/W | 0 | **1 = enabled**: software confirms initialisation is done (only then may the controller e.g. **clock SCL for incoming IBIs**). **Disabling while busy:** waits until a current IBI finishes, and until queued commands finish up to one with **TOC = 1**, then idles. **Reading 0 = the disable has completed.** |
| 30 | **RESUME** | R/W1C | 0 | reads **1 = SUSPENDED** (Halt state after any transfer error, see ERR_STATUS), **0 = RUNNING**. **Write 1 to resume.** |
| 29 | **ABORT** | R/W | 0 | **1 = Host Controller Abort** (H5 §6.8.4): terminate the current transaction at the next byte boundary. Behaviour depends on the mode (Table 6). |
| 28:13 | – | | | reserved |
| 12 | **HALT_ON_CMD_SEQ_TIMEOUT** | R/W | 0 | 1 = **halt** (enter the RESUME-indicated Halt state) when a command-sequence timeout ends a sequence; 0 = carry on (H7 §6.13.2) |
| 11:9 | – | | | reserved |
| 8 | **HOT_JOIN_CTRL** | R/W | 0 | **0 = ACK** Hot-Joins; **1 = NACK them and broadcast DISEC (DISHJ)** |
| 7 | **I2C_DEV_PRESENT** | R/W | 0 | **1 = legacy I²C devices present** (mixed bus). **Also selects HDR-TSL (1) vs HDR-TSP (0)** for ternary transfers. |
| 6 | **MODE_SELECTOR** | R/cW (or R) | IMPL | **0 = DMA, 1 = PIO**. Change only while **DISABLED**. Read-only if only one mode exists; with both, **reset = 1 (PIO)**. PIO only if PIO_SECTION_OFFSET is valid; DMA only if RING_HEADERS_SECTION_OFFSET is valid. |
| 5 | – | | | reserved |
| 4 | **DATA_BYTE_ORDER_MODE** | R | IMPL | **0 = little endian** (bits 7:0 first), **1 = big endian** (bits 31:24 first). Chosen by the implementer to suit the host (H5 §6.8.3). |
| 3 | **AUTOCMD_DATA_RPT** | R/W | IMPL | (v1.2) **0 = coalesced**: Auto-Command data after the IBI payload; **1 = separated**: new descriptors with STATUS_TYPE = AUTOCMD_READ. v1.1 only had 0. |
| 2:1 | – | | | reserved |
| 0 | **IBA_INCLUDE** | R/W | 0 | **1 = start every private transfer with 7E/W** (+Sr). Without it, target IBIs may win arbitration against your address and delay your transfer (or vice versa). |

### 7.4.3 Controller Device Address (CONTROLLER_DEVICE_ADDR) (BASE + 0x8)

The controller's **own dynamic address**. (Older drivers call this **MASTER_DEVICE_ADDR**.)

| Bit | Field | Access | Meaning |
|---|---|---|---|
| 31 | **DYNAMIC_ADDR_VALID** | R/W | 1 = DYNAMIC_ADDR is valid. **Must be 1 before passing the role.** An active primary sets it when it self-assigns its DA. In standby, the controller sets it when the active controller assigns one. |
| 30:23 | – | | reserved |
| 22:16 | **DYNAMIC_ADDR** | R/W | the controller's DA: **self-assigned by software as primary**, or assigned by the active controller (ENTDAA, SETDASA/SETAASA, SETNEWDA) when secondary |
| 15:0 | – | | reserved |

**Writable only in active mode.** In standby it's **read-only**, maintained by internal logic.

### 7.4.4 Host Controller Capabilities (HC_CAPABILITIES) (BASE + 0xC)

All **read-only**, IMPL unless stated.

| Bit | Field | Meaning |
|---|---|---|
| 31 | – | reserved |
| 30 | **SG_CAPABILITY_DC_EN** | scatter-gather for **Device Context** |
| 29 | **SG_CAPABILITY_IBI_EN** | SG for **IBI status/data rings** |
| 28 | **SG_CAPABILITY_CR_EN** | SG for **command/response rings** |
| 27:22 | – | reserved |
| 21:20 | **CMD_SIZE** | Command Descriptor size/format: **00 = 2 DWORDs**; others reserved |
| 19:14 | – | reserved |
| 13 | **SCHEDULED_COMMANDS_EN** | (v1.2) Scheduled Commands supported (≥1 extended capability present) |
| 12 | **IBI_CREDIT_COUNT_EN** | (v1.2) target IBI credit counting (§7.7.5) |
| 11 | **IBI_DATA_ABORT_EN** | (v1.2) IBI data abort (IBI_DATA_ABORT_CTRL) |
| 10 | **CMD_CCC_DEFBYTE** | **= 1**: CCCs with defining bytes via managed framing (**required since v1.1**) |
| 9:8 | – | reserved |
| 7 | **HDR_TS_EN** | HDR-Ternary supported (TSP vs TSL chosen by I2C_DEV_PRESENT) |
| 6 | **HDR_DDR_EN** | HDR-DDR supported |
| 5 | **STANDBY_CR_CAP** | can hand off the active role / **Standby Controller mode** (requires §7.7.11) |
| 4 | – | reserved |
| 3 | **AUTO_COMMAND** | Auto-Command supported |
| 2 | **COMBO_COMMAND** | Combo transfer commands supported |
| 1:0 | – | reserved |

> **Driver note: what's missing in v1.2.** Fields that some drivers know from older or
> draft layouts (e.g. MAX_DATA_LENGTH, DIRECT_COMMANDS_EN, MULTI_LANE_EN, HDR_BT_EN,
> DATA_BYTE_CFG_EN) are **reserved** in HCI v1.2. Don't infer HDR-BT or multi-lane support from
> these bit positions.

### 7.4.5 Reset Control (RESET_CONTROL) (BASE + 0x10)

| Bit | Field | Access | Meaning |
|---|---|---|---|
| 31:6 | – | | reserved |
| 5 | **IBI_QUEUE_RST** | R/W | flush the IBI queue; self-clears (**PIO only**) |
| 4 | **RX_FIFO_RST** | R/W | flush the RX data queue (PIO only) |
| 3 | **TX_FIFO_RST** | R/W | flush the TX data queue (PIO only) |
| 2 | **RESP_QUEUE_RST** | R/W | flush the response queue (PIO only) |
| 1 | **CMD_QUEUE_RST** | R/W | flush the command queue (PIO only) |
| 0 | **SOFT_RST** | R/W | **whole-controller reset and disable**: all registers return to reset values and the driver must re-initialise. Resets all queues, but **not the ring headers**. **Self-clears when done.** Writing it while it's still 1 is undefined. |

### 7.4.6 Present State (PRESENT_STATE) (BASE + 0x14)

| Bit | Field | Meaning |
|---|---|---|
| 31:3 | – | reserved |
| 2 | **AC_CURRENT_OWN** | **1 = BUS_OWNER** (active controller, owns SCL, can start transfers); **0 = NOT_BUS_OWNER** (must request and get the role first). Mirrored in STBY_CR_STATUS. Being 0 at all needs secondary logic and the standby capability. |
| 1:0 | – | reserved |

(A more detailed **PRESENT_STATE_DEBUG** is in the Debug extended capability.)

### 7.4.7 Interrupt Status (INTR_STATUS) (BASE + 0x20)

Status bits (**W1C**) per the H7 §6.14 model, set only if enabled in INTR_STATUS_ENABLE.

| Bit | Field | Meaning |
|---|---|---|
| 31:15 | – | reserved |
| 14 | **SCHED_CMD_MISSED_TICK_STAT** | a scheduled-commands tick was missed (H8) |
| 13 | **HC_ERR_CMD_SEQ_TIMEOUT_STAT** | command-sequence **timeout** (error) |
| 12 | **HC_WARN_CMD_SEQ_STALL_STAT** | command-sequence **stall** (warning) |
| 11 | **HC_SEQ_CANCEL_STAT** | the controller **cancelled a transaction sequence** (ended before TOC = 1) |
| 10 | **HC_INTERNAL_ERR_STAT** | **unrecoverable internal error** |
| 9:0 | – | reserved |

> **Note for driver writers.** Some drivers treat low bits of this register as "cascade"
> bits (a PIO summary at bit 8, one bit per ring at 7:0). **HCI v1.2 defines bits 9:0 as
> reserved.** Read PIO_INTR_STATUS and each RH_INTR_STATUS directly.

### 7.4.8 Interrupt Status Enable (INTR_STATUS_ENABLE) (BASE + 0x24)

The same bit positions with **_STAT_EN** suffixes (R/W, reset 0): 1 = log that condition into
INTR_STATUS (also needed for polling).

### 7.4.9 Interrupt Signal Enable (INTR_SIGNAL_ENABLE) (BASE + 0x28)

The same positions, **_SIGNAL_EN** (R/W, reset 0): 1 = a status bit going 0→1 **raises the host
interrupt**.

### 7.4.10 Interrupt Force (INTR_FORCE) (BASE + 0x2C)

The same positions, **_FORCE** (W): writing 1 simulates the event, which then shows up only if
the status (and signal) enables allow.

### 7.4.11 Device Address Table Section Offset (DAT_SECTION_OFFSET) (BASE + 0x30)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31:28 | **ENTRY_SIZE** | R | **0 = 2-DWORD (8-byte) entries**; 1–15 reserved |
| 27:19 | – | | reserved |
| 18:12 | **TABLE_SIZE** | R | number of **entries** (the total size is ENTRY_SIZE × TABLE_SIZE) |
| 11:0 | **TABLE_OFFSET** | R | offset from the instance base. **0 = not in registers: the driver must provide Device Context memory.** |

### 7.4.12 Device Characteristics Table Section Offset (DCT_SECTION_OFFSET) (BASE + 0x34)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31:28 | **ENTRY_SIZE** | R | **0 = 4-DWORD (16-byte) entries** |
| 27:24 | – | | reserved |
| 23:19 | **TABLE_INDEX** | **R/W** | **next DCT index** used by ENTDAA. It **auto-increments** after each device's characteristics are written. Software may set the starting index. |
| 18:12 | **TABLE_SIZE** | R | number of entries |
| 11:0 | **TABLE_OFFSET** | R | offset; **0 = driver memory** |

### 7.4.13 Ring Headers Section Offset (RING_HEADERS_SECTION_OFFSET) (BASE + 0x38)

| Bits | Field | Meaning |
|---|---|---|
| 31:16 | – | reserved |
| 15:0 | **SECTION_OFFSET** (R) | offset of the ring-headers section; **0 = no DMA / not implemented** |

### 7.4.14 PIO Section Offset (PIO_SECTION_OFFSET) (BASE + 0x3C)

| Bits | Field | Meaning |
|---|---|---|
| 15:0 | **SECTION_OFFSET** (R) | offset of the PIO section; **0 = no PIO** |

### 7.4.15 Extended Capabilities Section Offset (EXT_CAPS_SECTION_OFFSET) (BASE + 0x40)

| Bits | Field | Meaning |
|---|---|---|
| 15:0 | **SECTION_OFFSET** (R) | offset of the first extended capability; **0 = none** |

### 7.4.16 Internal Control Command Subtype Support (INT_CTRL_CMDS_EN) (BASE + 0x4C)

Read-only: which **Internal Control** sub-commands (CMD_ATTR = 0x7, field MIPI_CMD) exist.

| Bits | Field | Meaning |
|---|---|---|
| 31:16 | – | reserved |
| 15:1 | **MIPI_CMDS_SUPPORTED** | bit n = MIPI_CMD n supported (H11 Table 135). **Bit 4 = 1 always** (Target Reset Pattern, MIPI_CMD 0x4, is mandatory). **Bit 5 = 1 always** (at least some recovery/bus-reset procedures, MIPI_CMD 0x5, are mandatory). |
| 0 | **ICC_SUPPORT** | **= 1** (some Internal Control commands supported; 0 is illegal) |

### 7.4.17 IBI Notify Control (IBI_NOTIFY_CTRL) (BASE + 0x58)

| Bit | Field | Access | Meaning |
|---|---|---|---|
| 31:4 | – | | reserved |
| 3 | **NOTIFY_IBI_REJECTED** | R/W | 1 = queue a status entry when an **IBI is NACKed and auto-disabled** (by DAT IBI_REJECT or zero credit). With credit counting: **once per target while its credit stays 0.** |
| 2 | – | | reserved |
| 1 | **NOTIFY_CRR_REJECTED** | R/W | 1 = queue a status entry when a **CRR is NACKed and auto-disabled** (DAT CRR_REJECT) |
| 0 | **NOTIFY_HJ_REJECTED** | R/W | 1 = queue a status entry when a **Hot-Join is NACKed** (HOT_JOIN_CTRL = 1) |

(Older driver names: NOTIFY_SIR_REJECTED and NOTIFY_MR_REJECTED, the same bits 3 and 1.)

### 7.4.18 IBI Data Abort Control (IBI_DATA_ABORT_CTRL) (BASE + 0x5C)

(New in v1.2. If HC_CAPABILITIES.IBI_DATA_ABORT_EN = 0, it reads as all zeros.)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31 | **IBI_DATA_ABORT_MON** | R/W | enable the monitoring logic (the driver may then request aborts) |
| 30:21 | – | | reserved |
| 20:18 | **MATCH_STATUS_TYPE** | W | the STATUS_TYPE from the first status descriptor of that payload: **000 REGULAR_IBI** or **100 AUTOCMD_READ** only |
| 17:16 | **AFTER_N_CHUNKS** | W | **0 = abort immediately**; **1–3 = allow N more chunks first** (if the target ends earlier, no abort) |
| 15:9 | MATCH_IBI_ID[7:1] | W | the target's address |
| 8 | MATCH_IBI_ID[0] | W | **must be 1** (RnW). **Writes with bit 8 = 0 are ignored** (except the MON bit). |
| 7:0 | – | | reserved |

Matches against the **first** status descriptor's IBI_ID and STATUS_TYPE. Mismatch, or the
payload already finished → nothing happens. **Not sticky.**

### 7.4.19 Device Context Base Address Low (DEV_CTX_BASE_LO) (BASE + 0x60)

- Points at driver memory holding the **DAT and/or DCT** (when TABLE_OFFSET = 0 in either section
  register). Present only on DMA-capable controllers; otherwise read-only, and the DAT and DCT must
  be registers.
- **Size = sizeof(DAT) + sizeof(DCT)** (entries × entry size each).
- Without SG: **one contiguous allocation**. With SG (**SG_CAPABILITY_DC_EN**): contiguous, or a
  **Memory Descriptor array** (set **DEV_CTX_SG.BLP = 1** and **LIST_SIZE**).
- **BASE_LO [31:0]** (R/W): the low 32 bits. **DWORD-aligned** (bits 1:0 = 0).

### 7.4.20 Device Context Base Address High (DEV_CTX_BASE_HI) (BASE + 0x64)

**BASE_HI [31:0]** (R/W): the high 32 bits of the Device Context pointer. The same presence rules
apply.

### 7.4.21 Device Context Scatter-Gather Support (DEV_CTX_SG) (BASE + 0x68)

Present only with DMA access **and** SG_CAPABILITY_DC_EN.

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31 | **BLP** | R/W | **0 = BUFFER** (the pointer is the memory), **1 = LIST** (the pointer is an array of Memory Descriptors) |
| 30:16 | – | R/W | reserved |
| 15:0 | **LIST_SIZE** | R/W | number of list entries |

> **Bring-up checklist from this chapter.** Read HCI_VERSION (0x120?) → read the section
> offsets (DAT/DCT TABLE_OFFSET ≠ 0? PIO/RING ≠ 0?) → HC_CAPABILITIES → INT_CTRL_CMDS_EN
> (bits 4 and 5 set) → walk the extended capabilities → program CONTROLLER_DEVICE_ADDR
> (DA + VALID) → HC_CONTROL: I2C_DEV_PRESENT, IBA_INCLUDE, HOT_JOIN_CTRL, MODE_SELECTOR → set
> BUS_ENABLE last → set the INTR_STATUS_ENABLE and SIGNAL_ENABLE bits.

## Check yourself

1. Which registers' offsets are fixed, and how do you find everything else?
2. A controller reports DAT TABLE_OFFSET = 0 and DCT TABLE_OFFSET = 0x200. Where do the DAT and DCT
   live, and how big is the Device Context allocation for 16 DAT entries?
3. Why does writing BUS_ENABLE = 0 not take effect immediately?
4. What does HC_CONTROL.I2C_DEV_PRESENT change besides mixed-bus timing?
