# H10c · Ring header registers

MIPI I3C HCI v1.2 §7.6. The DMA-mode registers: the Ring Headers preamble (RHS_CONTROL),
the eight header offsets, and each Ring Header descriptor's 24 registers: setup,
CHUNK_CONTROL, interrupts, status and control, the two pointer registers, base addresses
and scatter-gather. The behaviour is in H4 (§6.6).

## 7.6 Ring Headers Specific Registers

In DMA mode, the controller exposes **up to 8 ring headers**, one per **ring bundle**
(command/response rings + IBI rings). The section starts at **RING_HEADERS_SECTION_OFFSET**
with a **preamble** (how many bundles the hardware supports, the header descriptor size as a
power of 2, and a driver limit), then the **header offsets**.

```
RHS + 0x00  RHS_CONTROL
RHS + 0x04  RH0_OFFSET ─► Ring Header 0 descriptor
RHS + 0x08  RH1_OFFSET ─► Ring Header 1 descriptor
  …
RHS + 0x20  RH7_OFFSET ─► Ring Header 7 descriptor
```

### 7.6.1 Ring Headers Preamble (RHS_CONTROL) (RHS + 0x0)

| Bits | Field | Access | Reset | Meaning |
|---|---|---|---|---|
| 31:24 | **PREAMBLE_SIZE** | R | 0x10 | preamble length in DWORDs (0x10 leaves room for 8 headers, aligned) |
| 23:16 | **HEADER_SIZE** | R | 0x5 | **header descriptor size = 2^HEADER_SIZE DWORDs**. Reset 5 → 32 DWORDs = **128 bytes** (example: 3 → 8 DWORDs = 32 bytes) |
| 15:8 | – | | | reserved |
| 7:4 | **MAX_HEADER_COUNT_CAPABILITY** | R | 0x4 (IMPL) | bundles the hardware supports (0–8) |
| 3:0 | **MAX_HEADER_COUNT** | **R/W** | 0 | bundles the **driver** enables (0–8, ≤ capability). **Change only while all bundles are disabled.** |

### 7.6.2 Ring Header 0 Offset (RH0_OFFSET) (RHS + 0x4)

**OFFSET [31:0]** (R): offset of **bundle 0's** header descriptor, **relative to the HCI base**
(not to RHS).

### 7.6.3 Ring Header 1 Offset (RH1_OFFSET) (RHS + 0x8)

The same, for bundle 1.

### 7.6.4 Ring Header 2 Offset (RH2_OFFSET) (RHS + 0xC)

The same, for bundle 2.

### 7.6.5 Ring Header 3 Offset (RH3_OFFSET) (RHS + 0x10)

The same, for bundle 3.

### 7.6.6 Ring Header 4 Offset (RH4_OFFSET) (RHS + 0x14)

The same, for bundle 4.

### 7.6.7 Ring Header 5 Offset (RH5_OFFSET) (RHS + 0x18)

The same, for bundle 5.

### 7.6.8 Ring Header 6 Offset (RH6_OFFSET) (RHS + 0x1C)

The same, for bundle 6.

### 7.6.9 Ring Header 7 Offset (RH7_OFFSET) (RHS + 0x20)

The same, for bundle 7.

### 7.6.10 Ring Header Descriptor (RH +)

One per supported bundle, located by RHn_OFFSET. Layout in H4 §6.6.4.

| RH + | Register | RH + | Register |
|---|---|---|---|
| 0x00 | CR_SETUP | 0x30/0x34 | RH_CMD_RING_BASE_LO/HI |
| 0x04 | IBI_SETUP | 0x38/0x3C | RH_RESP_RING_BASE_LO/HI |
| 0x08 | CHUNK_CONTROL | 0x40/0x44 | RH_IBI_STATUS_RING_BASE_LO/HI |
| 0x10–0x1C | RH_INTR_STATUS / _STATUS_ENABLE / _SIGNAL_ENABLE / _FORCE | 0x48/0x4C | RH_IBI_DATA_RING_BASE_LO/HI |
| 0x20 | RH_STATUS | 0x50 | RH_CMD_RING_SG |
| 0x24 | RH_CONTROL | 0x54 | RH_RESP_RING_SG |
| 0x28 | RH_OPERATION1 | 0x58 | RH_IBI_STATUS_RING_SG |
| 0x2C | RH_OPERATION2 | 0x5C | RH_IBI_DATA_RING_SG |

(Older drivers call these RH_CR_SETUP, RH_IBI_SETUP, RH_RING_STATUS, RH_RING_CONTROL,
RH_RING_OPERATION1/2: the same registers.)

#### 7.6.10.1 CR Setup (CR_SETUP) (RH + 0x0)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31:24 | **XFER_STRUCT_SIZE** | R (IMPL) | **Transfer Descriptor size in bytes. Minimum 20** (a Command Descriptor of 2 DWORDs + a Data Buffer Descriptor + a 64-bit pointer, H11 §8.3). 0–19 illegal; larger multiples of 4 = **vendor extensions** (alignment or extra fields). |
| 23:16 | **RESP_STRUCT_SIZE** | R (IMPL) | **Response Descriptor size in bytes, minimum 4**. 0–3 illegal; larger = vendor. |
| 15:8 | – | | reserved |
| 7:0 | **RING_SIZE** | **R/W**, reset 0 | number of **command/response pairs**. **0 = command/response rings disabled** (only the IBI rings in use); **1 illegal**; **2–255 valid** (4 or more is practical). |

- Allocate **XFER_STRUCT_SIZE × RING_SIZE** (command) and **RESP_STRUCT_SIZE × RING_SIZE**
  (response) bytes: contiguous, or with SG, Memory Descriptor chunks that are **each a multiple of
  the structure size** and together hold RING_SIZE structures.
- **Set RING_SIZE before starting the bundle.**
- If a structure size is larger than the minimum, **allocate for the larger size and don't use the
  extra bytes**: they belong to the implementer.

#### 7.6.10.2 IBI Setup (IBI_SETUP) (RH + 0x4)

| Bits | Field | Access | Reset | Meaning |
|---|---|---|---|---|
| 31:24 | **IBI_STATUS_STRUCT_SIZE** | R | 0x4 | IBI Status Descriptor size in bytes |
| 23:16 | **IBI_STATUS_RING_SIZE** | R/W | 0 | entries in the status ring. **0 = IBI rings disabled for this bundle**; 1 illegal; 2–255 valid |
| 15:13 | – | | | reserved |
| 12:10 | **CHUNK_SIZE** | R/W | 0 | **0 → 4 B, 1 → 8, 2 → 16, 3 → 32, 4 → 64, 5 → 128, 6 → 256 bytes**; 7 reserved. Bytes per chunk = **2^(CHUNK_SIZE+2)**. |
| 9:0 | **CHUNK_COUNT** | R/W | 0 | chunks in the data ring (0–0x3FF). **Data ring bytes = CHUNK_COUNT × chunk bytes.** |

- Allocate **IBI_STATUS_STRUCT_SIZE × IBI_STATUS_RING_SIZE** for status and **CHUNK_COUNT × chunk
  bytes** for data (contiguous, or SG pieces that are each a multiple of the structure or chunk
  size).
- **Set IBI_STATUS_RING_SIZE and CHUNK_COUNT before starting.** Both 0 → the controller serves **no
  IBIs** on this bundle.

> **Worked sizing.** IBI payloads are usually ≤ 8 bytes (MDB + a few), with an occasional
> 200-byte report. Choose CHUNK_SIZE = 1 (8 B) and CHUNK_COUNT = 512 → a **4 KB** data ring.
> Small IBIs use 1 chunk; a 200-byte one uses 25. One status descriptor covers up to 255 chunks
> (2040 B at 8 B per chunk).

#### 7.6.10.3 Chunk Control (CHUNK_CONTROL) (RH + 0x8)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31:0 | **CHUNK_COUNTER** | R/W | **monotonic counter.** The driver **adds the number of chunks it freed** (no modulo, H4 §6.6.3.2). Read it to learn where the oldest allocation starts. |

> **Spec tension.** Here: "the **driver** shall reset this field before enabling the
> bundle". §6.6.3.2: "the **controller** shall clear this field when the bundle is enabled",
> and §6.6.1 also has the controller zero its fields on ENABLE. Do both: the driver writes 0
> before ENABLE, and a compliant controller zeroes it on ENABLE anyway.

#### 7.6.10.4 Ring Interrupt Status (RH_INTR_STATUS) (RH + 0x10)

All **R/W1C**.

| Bit | Field | Set when |
|---|---|---|
| 31:13 | – | reserved |
| 12 | **IBI_READY_STAT** | an IBI has been received (status and data available) |
| 11 | **TRANSFER_COMPLETION_STAT** | a transfer whose Transfer Descriptor had **IOC = 1** completed |
| 10 | **RING_OP_STAT** | the ring's state changed to **RUNNING, ABORTED or STOPPED** |
| 9 | **TRANSFER_ERR_STAT** | **any error** during a transfer (details in its response) |
| 8:7 | – | reserved |
| 6 | **IBI_RING_FULL_STAT** | **no room** in the IBI status or data ring for an incoming IBI |
| 5 | **TRANSFER_ABORT_STAT** | a transfer was aborted |
| 4:0 | – | reserved |

(Some drivers know a bit-7 "WARN_INS_STOP_MODE": reserved in v1.2.)

#### 7.6.10.5 Ring Interrupt Status Enable (RH_INTR_STATUS_ENABLE) (RH + 0x14)

The same positions, **_STAT_EN** (R/W, reset 0): IBI_READY [12], TRANSFER_COMPLETION [11], RING_OP
[10], TRANSFER_ERR [9], IBI_RING_FULL [6], TRANSFER_ABORT [5].

#### 7.6.10.6 Ring Interrupt Signal Enable (RH_INTR_SIGNAL_ENABLE) (RH + 0x18)

The same positions, **_SIGNAL_EN** (R/W, reset 0): 1 = raise the host interrupt when the matching
status bit in **this** header is set.

#### 7.6.10.7 Ring Interrupt Force (RH_INTR_FORCE) (RH + 0x1C)

The same positions, **_FORCE** (W): simulate, subject to this header's two enables.

#### 7.6.10.8 Ring Status (RH_STATUS) (RH + 0x20)

| Bit | Field | Meaning |
|---|---|---|
| 31:4 | – | reserved |
| 3 | **LOCKED** | bundle locked (H4 §6.6.5.2) |
| 2 | **ABORTED** | aborted. **To resume: clear the abort condition, then write the enqueue pointer (doorbell).** |
| 1 | **RUNNING** | 1 = running. **When not running, ENQ writes don't start processing.** |
| 0 | **ENABLED** | 1 = enabled. **When disabled, nothing works on this ring.** |

All read-only, reset 0. They reflect the **result** of RH_CONTROL requests.

#### 7.6.10.9 Ring Control (RH_CONTROL) (RH + 0x24)

| Bit | Field | Access | Meaning |
|---|---|---|---|
| 31:3 | – | | reserved |
| 2 | **ABORT** | R/W | 1 = **ring abort request** (stop the current transfer at the earliest opportunity, then block later descriptors); 0 = clear (resume) |
| 1 | **RS** | R/W | 1 = **start**, 0 = **stop** (graceful, at the next boundary). Status shows in RH_STATUS.RUNNING. **Only toggle while ENABLE = 1.** |
| 0 | **ENABLE** | R/W | 1 = enable (RH_STATUS.ENABLED). **0→1 resets all internal hardware pointers.** 0 = disable. |

**Request/status split:** write RH_CONTROL, then **poll RH_STATUS** (or wait for RING_OP_STAT)
to know the change has happened. A stop request completes only at a boundary.

#### 7.6.10.10 Ring Operation 1 (RH_OPERATION1) (RH + 0x28)

**Driver-written pointers:**

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31:24 | – | | reserved |
| 23:16 | **IBI_DEQ_PTR** | R/W | IBI status ring dequeue pointer (driver consumed up to here) |
| 15:8 | **CR_SW_DEQ_PTR** | R/W | command/response **software dequeue** pointer (responses consumed) |
| 7:0 | **CR_ENQ_PTR** | R/W | command/response **enqueue** pointer. **Writing it is the doorbell.** |

> **Read-modify-write hazard.** The three pointers share one register. Updating CR_ENQ_PTR
> from the submit path while the ISR updates CR_SW_DEQ_PTR or IBI_DEQ_PTR can clobber the
> other field unless you write back **your cached current values** of the fields you
> aren't changing, or serialise the two paths with a lock. (Writing a stale IBI_DEQ_PTR
> could "un-consume" IBI statuses.)

#### 7.6.10.11 Ring Operation 2 (RH_OPERATION2) (RH + 0x2C)

**Controller-written pointers** (read-only):

| Bits | Field | Meaning |
|---|---|---|
| 31:24 | – | reserved |
| 23:16 | **IBI_ENQ_PTR** | IBI status ring enqueue pointer (controller produced up to here) |
| 15:8 | – | reserved |
| 7:0 | **CR_DEQ_PTR** | command/response dequeue pointer (commands executed = responses produced) |

#### 7.6.10.12 Command Ring Base Address Low (RH_CMD_RING_BASE_LO) (RH + 0x30)

**BASE_LO [31:0]** (R/W): the low 32 bits of the command ring's physical address (or of its SG
list). **DWORD-aligned** (bits 1:0 = 0).

#### 7.6.10.13 Command Ring Base Address High (RH_CMD_RING_BASE_HI) (RH + 0x34)

**BASE_HI [31:0]** (R/W): the high 32 bits.

#### 7.6.10.14 Response Ring Base Address Low (RH_RESP_RING_BASE_LO) (RH + 0x38)

**BASE_LO** (R/W), DWORD-aligned.

#### 7.6.10.15 Response Ring Base Address High (RH_RESP_RING_BASE_HI) (RH + 0x3C)

**BASE_HI** (R/W).

#### 7.6.10.16 IBI Status Ring Base Address Low (RH_IBI_STATUS_RING_BASE_LO) (RH + 0x40)

**BASE_LO** (R/W), DWORD-aligned.

#### 7.6.10.17 IBI Status Ring Base Address High (RH_IBI_STATUS_RING_BASE_HI) (RH + 0x44)

**BASE_HI** (R/W).

#### 7.6.10.18 IBI Data Ring Base Address Low (RH_IBI_DATA_RING_BASE_LO) (RH + 0x48)

**BASE_LO** (R/W), DWORD-aligned.

#### 7.6.10.19 IBI Data Ring Base Address High (RH_IBI_DATA_RING_BASE_HI) (RH + 0x4C)

**BASE_HI** (R/W).

#### 7.6.10.20 Command Ring Scatter-Gather Support (RH_CMD_RING_SG) (RH + 0x50)

| Bits | Field | Access | Meaning |
|---|---|---|---|
| 31 | **BLP** | R/W | **0 = BUFFER** (the base pointer is the ring); **1 = LIST** (the base pointer is an array of Memory Descriptors: SG ring) |
| 30:16 | – | R/W | reserved |
| 15:0 | **LIST_SIZE** | R/W | number of list entries |

Present (for all four rings) only if **SG_CAPABILITY_CR_EN** (command/response) or
**SG_CAPABILITY_IBI_EN** (IBI) is set (H2 §6.2.1).

#### 7.6.10.21 Response Ring Scatter-Gather Support (RH_RESP_RING_SG) (RH + 0x54)

The same format, for the response ring.

#### 7.6.10.22 IBI Status Ring Scatter-Gather (RH_IBI_STATUS_RING_SG) (RH + 0x58)

The same format, for the IBI status ring.

#### 7.6.10.23 IBI Data Ring Scatter-Gather Support (RH_IBI_DATA_RING_SG) (RH + 0x5C)

The same format, for the IBI data ring.

> **Bundle bring-up as register writes:**
> ```
> rh = HCI_BASE + RHn_OFFSET
> sz  = rd(rh+0x00)            → XFER/RESP struct sizes
> wr(rh+0x00, RING_SIZE=64)    ; wr(rh+0x04, STATUS_RING=32 | CHUNK_SIZE=1<<10 | CHUNK_COUNT=512)
> wr(rh+0x30..0x4C, base addresses) ; (opt) wr(rh+0x50..0x5C, SG)
> wr(rh+0x08, 0)               ; CHUNK_COUNTER
> wr(rh+0x24, ENABLE)          ; poll rd(rh+0x20).ENABLED
> wr(rh+0x14/0x18, 0x1E60)     ; enable bits 12,11,10,9,6,5
> wr(rh+0x24, ENABLE|RS)       ; poll RUNNING
> ```

## Check yourself

1. HEADER_SIZE reads 6. How far apart may two ring header descriptors be, at minimum?
2. Why must RING_SIZE be at least 2?
3. A driver writes RH_OPERATION1 = new CR_ENQ_PTR, with zeros in the other fields. What breaks?
4. RH_STATUS reads ENABLED = 1, RUNNING = 0, ABORTED = 1. What steps resume processing?
