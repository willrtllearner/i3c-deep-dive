# H11 · Data structures (DAT, DCT, descriptors)

MIPI I3C HCI v1.2 §8. Every structure the driver and the controller exchange: the two
per-device tables (DAT, DCT), the Transfer Descriptor and its Data Buffer Descriptor, the
Command Descriptor in all its types (Address Assignment, Internal Control with all eight
sub-commands, and the TCRI transfer types), the Response Descriptor, the IBI Status
Descriptor in all five of its status types, and the Memory Descriptor used for
scatter-gather. H5 and H6 describe how these flow; this chapter is the field-level reference.

## 8 Data Structures

Some of these structures live **in registers** (so the driver never allocates them), some
live **in driver-allocated memory**, and two (DAT and DCT) can live in **either**, chosen by
the implementation:

| Structure | Size | Where it lives | Who writes it | Section |
|---|---|---|---|---|
| DAT entry | 2 DW | registers **or** Device Context memory | driver (controller reads) | 8.1 |
| DCT entry | 4 DW | registers **or** Device Context memory | controller (driver reads) | 8.2 |
| Transfer Descriptor | ≥ 5 DW | Command Ring (DMA only) | driver | 8.3 |
| Data Buffer Descriptor | 3 DW | inside the Transfer Descriptor | driver | 8.3.1 |
| Command Descriptor | 2 DW | Command Queue Port (PIO) or inside a Transfer Descriptor (DMA) | driver | 8.4 |
| Response Descriptor | 1 DW | Response Queue Port (PIO) or Response Ring (DMA) | controller | 8.5 |
| IBI Status Descriptor | 1 DW | IBI Port (PIO) or IBI Status Ring (DMA) | controller | 8.6 |
| Memory Descriptor | 3 DW | scatter-gather list in memory | driver | 8.7 |

The arrows matter for RTL: driver-written structures are **inputs you must validate**, and
controller-written structures are **outputs whose every reserved bit you must drive to 0**.

## 8.1 Device Address Table (DAT)

The DAT is the controller's **per-target address book**. One entry per attached target that
has a Dynamic Address, plus one entry per **Group Address** you have assigned (if groups are
supported, §6.4.3). Commands that need a target name it by **DEV_INDEX**, an index into this
table, never by raw address.

- **Where it is:** DAT_SECTION_OFFSET (§7.4.11) gives the offset and the entry count. If
  TABLE_OFFSET reads 0x000, the DAT is **not in registers**: the driver must allocate it in
  memory as **Device Context** (§6.3.3), and program the base address registers (§7.4.19–20).
- **Who fills it:** software. The hardware **reads** it during Dynamic Address Assignment
  and for every transfer, IBI match and auto-response.
- **IBI priority:** per-device IBI priority is something software controls through the
  **order in which addresses are assigned** (lower address wins arbitration), not a DAT field.
- **Memory-resident DAT needs a nudge.** The controller can't snoop memory writes, so after
  you change an entry in memory, send **Internal Control 0x3, Device Context Update**
  (§8.4.2.3).

**Address rules.** HCI supports **7-bit** target addresses only.

- If a device is addressed by **Dynamic Address**, its Static Address **shall not** be used.
- STATIC_ADDRESS is only meaningful for (a) I3C targets that get their DA via **SETDASA**, and
  (b) **I2C targets**, which always have a static address.

### DAT entry layout (Table 130), 64 bits

| Bits | Field | Meaning |
|---|---|---|
| 63:59 | – | reserved |
| 58:51 | **AUTOCMD_HDR_CODE** | HDR command code for the **Auto-Command read** (only if the read is in HDR). For DDR and Ternary, a value **below 0x80 is forced to 0x80** (a read command needs bit 7 = 1). |
| 50:48 | **AUTOCMD_MODE** | Mode and speed of the auto-read: 0–4 = SDR0–SDR4 (SDR0 = full fSCL, up to 12.5 MHz; 1–4 = reduced rates, TCRI §7.1.1.1), **5 = HDR-Ternary** (TSP vs TSL picked by HC_CONTROL.I2C_DEV_PRESENT), **6 = HDR-DDR**, 7 = reserved. Only valid when DEVICE = I3C. |
| 47:40 | **AUTOCMD_VALUE** | MDB value that triggers an auto-read |
| 39:32 | **AUTOCMD_MASK** | which MDB bits are compared |
| 31 | **DEVICE** | 0 = I3C, 1 = I2C |
| 30:29 | **DEV_NACK_RETRY_CNT** | 0 = no retry on NACK, 1–3 = up to 1–3 retries. (The "0 means no retry" rule does **not** cover Direct CCCs, which follow TCRI §6.3.) |
| 28:26 | **RING_ID** | which **Ring Bundle** receives this device's IBIs (DMA) |
| 25:24 | – | reserved |
| 23:16 | **DYNAMIC_ADDRESS** | bits 22:16 = the DA; **bit 23 = its parity bit**, computed by software (8.1.2). **DA = 7'h00 disables the entry.** |
| 15 | **TS** | 1 = timestamp this device's IBIs |
| 14 | **CRR_REJECT** | 1 = NACK this device's **Controller Role Requests** and send DISEC to stop them. Only valid if the controller declares Standby Controller capability. |
| 13 | **IBI_REJECT** | 1 = NACK this device's **IBIs** and send DISEC. **Ignored** while IBI credit counting (§6.9.5) is supported **and** enabled. |
| 12 | **IBI_PAYLOAD** | mirrors BCR[2]: 1 = IBIs carry data after the MDB (continuation is signalled by the T-bit) |
| 11:7 | – | reserved |
| 6:0 | **STATIC_ADDRESS** | I2C address, or the I3C static address used by SETDASA |

> **The match-anything trap.** If **AUTOCMD_VALUE and AUTOCMD_MASK are both 0**, the entry
> matches an IBI with **any** MDB (§6.11). A "zeroed" DAT entry for an auto-command-capable
> controller therefore fires an auto-read on **every** IBI from that device, unless
> auto-command is disabled elsewhere. Initialise the mask deliberately.

RTL notes:

- Reserved bits are R/W in a register-resident DAT: store them or tie them off, but don't
  give them meaning.
- The REJECT bits are **per-device** policy. The global equivalents (HC_CONTROL / IBI
  notify registers, H10a) also apply; implement them as an OR of "reject" decisions.
- IBI_PAYLOAD tells the bus engine whether to keep clocking after the MDB. A wrong value
  either chops a payload (0 when the device has data) or reads a garbage byte the target
  then ends with T = 0 (1 when it has none).

### 8.1.1 DAT Usage for Transfer Commands

- **Every target used by transfer commands needs its own DAT entry.**
- Software puts a DAT index in every transfer command that addresses one target by its DA,
  and in every **write-type** command to a **Group Address**.
- **Broadcast CCCs use no DAT entry** (§6.7). The address is 7'h7E by definition.
- Address Assignment Commands (8.4.1) also need DAT entries, for every device that ENTDAA or
  SETDASA will find or is expected to find.

> **The 32-address ceiling.** DEV_INDEX is **5 bits**, so a compliant controller can name
> at most **32** distinct I3C addresses at a time (Dynamic **plus** Group). More devices can
> exist on the bus, but they can't all be addressable at once: the driver must swap DAT
> entries. A smaller DAT (a common cost cut in register-resident designs) lowers the ceiling
> further. Bus planning for large sensor hubs runs straight into this.

### 8.1.2 DAT Addressing and Parity Bit

- Software writes DYNAMIC_ADDRESS (DA in 22:16, parity in 23) **before** the entry is used
  by any Address Assignment or Transfer Command.
- **DA = 7'h00 ⇒ entry disabled.** It's invalid for transfers and is **never matched** by an
  incoming IBI (7'h00 is a reserved address, Basic §5.1.2.2.5).
- The parity bit is the one ENTDAA sends after the assigned address (Basic §5.1.4.2), and it
  is **odd parity**:

  **PARITY = ~XOR(ADDR[6:0])** (the 8 bits DA + parity always have an odd number of 1s).

- The controller may **use** bit 23 as given, or **ignore it and recompute** it from 22:16.
  Which one is an implementer's choice, so a driver must always write the correct value.

Worked example: DA = 0x08 (0001000) has one 1 → XOR = 1 → parity = 0 → field = **0x08**.
DA = 0x09 (0001001) has two 1s → XOR = 0 → parity = 1 → field = **0x89**.

> **Design choice.** Recomputing parity in hardware costs a 7-input XOR and removes a class
> of driver bugs (a stale bit 23 after a DA change makes the target see a parity error and
> NACK). Most silicon recomputes. Test both: a driver that writes a wrong bit 23 must still
> work on a recomputing controller, and is a bug on a trusting one.

## 8.2 Device Characteristic Table (DCT)

The DCT is the **output** of ENTDAA: for every device that took part, the controller records
the 48-bit **PID**, **BCR**, **DCR** and the **Dynamic Address** it assigned.

- Location and size: DCT_SECTION_OFFSET (§7.4.12). Like the DAT it can be registers or
  Device Context memory.
- If it's in memory, the **driver should not write it**. It belongs to the controller.
- The **TABLE_INDEX** field of DCT_SECTION_OFFSET is the controller's write cursor (8.4.1.1).

### DCT entry layout (Table 131), 128 bits, all read-only

| Bits | Field | Meaning |
|---|---|---|
| 127:104 | – | reserved |
| 103:96 | **DYNAMIC_ADDRESS** | assigned DA, **including parity** (same packing as the DAT) |
| 95:80 | – | reserved |
| 79:72 | **BCR** | Bus Characteristics Register |
| 71:64 | **DCR** | Device Characteristics Register |
| 63:48 | – | reserved |
| 47:32 | **PID_LO** | PID bits 15:0 |
| 31:0 | **PID_HI** | PID bits 47:16 |

> **Spec slip.** Table 131 says PID_HI holds "bits [48:16]". That's 33 bits in a 32-bit
> field; a 48-bit PID has bits 47:0, so it's **47:16**.

> **Byte order gotcha.** ENTDAA sends the PID **MSB first** (PID[47] is the first bit on the
> wire). Note the split: the **high** 32 bits go in the **low** DWORD (DW0) and the low 16
> bits in DW1. A driver that reconstructs the PID as `DW1<<32 | DW0` gets it scrambled. The
> correct expression is `(DW0 << 16) | (DW1 & 0xFFFF)`.

## 8.3 Transfer Descriptor

**DMA only.** The unit the driver places on a **Command Ring** (H4). It is:

- one **Command Descriptor** (2 DW, 8.4), then
- one **Data Buffer Descriptor** (3 DW, 8.3.1), so **5 DW minimum**.

DW0 is always the **low DWORD of the Command Descriptor**. An implementation may define a
**larger** Transfer Descriptor (CR_SETUP.XFER_STRUCT_SIZE, §7.6.10.1). If it does, the first 5
DWs keep this layout and the extra DWs are **vendor extensions**. A driver must step through the
ring by XFER_STRUCT_SIZE, not by a hardcoded 20 bytes.

Two ways to describe the data (Figure 49):

| BLP | Buffer pointer points to | BLOCK_SIZE means |
|---|---|---|
| 0 | the data itself, one **physically contiguous** buffer | buffer size in **bytes** |
| 1 | an array of **Memory Descriptors** (8.7): a **scatter-gather list** | list length in **entries** |

```
 Command Ring                         memory
 ┌───────────────────────┐
 │ CMD DW0               │
 │ CMD DW1               │
 │ BLP=0 IOC  BLOCK_SIZE │
 │ BUF_PTR_LO  ──────────┼──────────► [ contiguous data buffer ]
 │ BUF_PTR_HI            │
 ├───────────────────────┤
 │ CMD DW0               │
 │ CMD DW1               │
 │ BLP=1 IOC  LIST_SIZE  │            Memory Descriptor array
 │ LIST_PTR_LO ──────────┼──────────► [ ptr_lo ptr_hi size ] ──► block 0
 │ LIST_PTR_HI           │            [ ptr_lo ptr_hi size ] ──► block 1
 └───────────────────────┘            [ ...                ]
 Response Ring: one Response Descriptor per Transfer Descriptor (N : N)
```

### 8.3.1 Data Buffer Descriptor

Always inside a Transfer Descriptor (never stand-alone). Scatter-gather lists always use the
Memory Descriptor format (8.7).

| DW / Bits | Field | Meaning |
|---|---|---|
| DW4 31:0 | **BUFFER_PTR_HI** | upper 32 bits of the pointer |
| DW3 31:0 | **BUFFER_PTR_LO** | lower 32 bits of the pointer |
| DW2 31 | **BLP** | 0 = BUFFER (direct), 1 = LIST (scatter-gather) |
| DW2 30 | **IOC** | Interrupt On Completion: raise **TRANSFER_COMPLETION_STAT** (§7.6.10.4) when this transfer completes (§6.6.2.2, §6.8.2) |
| DW2 29:16 | – | reserved |
| DW2 15:0 | **BLOCK_SIZE** | BLP = 0: buffer size in bytes. BLP = 1: list size in entries |

(Table 132 lists the fields as HI, LO, then the control DW. The order in memory follows the
Figure 49 picture, control DW first and then LO, HI, so the pointer is DW3–DW4.)

Rules:

- **Scatter-gather alignment.** Every list entry **except the last** must be a **multiple
  of 4 bytes**. The last may be any length, and the controller pads to the DWORD boundary.
  So a DMA engine never has to merge a partial DWORD across two blocks, which keeps the RTL
  simple. A driver that hands in an odd-sized middle block breaks this contract.
- **BLOCK_SIZE = 0 with BLP = 0** is legal only for transfers with **no data bytes**, whose
  whole point is the address ACK (for example a direct CCC with no payload).
- **IOC** is how you coalesce interrupts: set it only on the last of a batch and take one
  interrupt per batch. (In DMA mode **every** transfer still produces a Response Descriptor;
  IOC only controls the interrupt.)

## 8.4 Command Descriptor

The 64-bit (2 DW), **write-only** structure that schedules one action while the controller is
**Active Controller**. How you deliver it depends on the mode (§6.8):

- **PIO:** write both DWs to **COMMAND_QUEUE_PORT** (§6.8.1).
- **DMA:** it's DW0–DW1 of a Transfer Descriptor on a Command Ring (§6.8.2).

**CMD_ATTR (bits 2:0) selects the type**, and the type decides how the other 61 bits are read:

| Code | Type | CMD_ATTR | Defined in |
|---|---|---|---|
| R | **Regular Transfer** | 0x0 | TCRI §7.1.2.2 |
| I | **Immediate Data Transfer** | 0x1 | TCRI §7.1.2.1 |
| A | **Address Assignment** | 0x2 | HCI 8.4.1 |
| C | **Combo Transfer** | 0x3 | TCRI §7.1.2.3 |
| M | **Internal Control** | 0x7 | HCI 8.4.2 |
| – | (4, 5, 6) | – | reserved |

The three **transfer** types are normatively in the **TCRI spec** (§7.1.1, §7.1.2); HCI only
adds the controller-specific rules in 8.4.3. Address Assignment and Internal Control are
defined **here**.

Field order per type (Figures 50 and 51), most significant field first:

| Type | DW1 | DW0 |
|---|---|---|
| Immediate | DATA_BYTE_4 · DATA_BYTE_3 · DATA_BYTE_2 · DATA_BYTE_1 **or DEF_BYTE** | (TOC · WROC · RnW) · MODE · DTT · rsvd · DEV_INDEX · CP · CMD · TID · CMD_ATTR |
| Regular | DATA_LENGTH · reserved · DEF_BYTE | (TOC · WROC · RnW) · MODE · (DBP · SRE) · rsvd · DEV_INDEX · CP · CMD · TID · CMD_ATTR |
| Combo | DATA_LENGTH · reserved · OFFSET **or** SUBOFFSET | (TOC · WROC · RnW) · MODE · DLP · … · DEV_INDEX · CP · CMD · TID · CMD_ATTR |
| Address Assignment | reserved | TOC · WROC · DEV_COUNT · rsvd · DEV_INDEX · rsvd · CMD · TID · CMD_ATTR |
| Internal Control | VENDOR_SPECIFIC | MIPI_RESERVED (sub-command fields) · MIPI_CMD · VENDOR_INFO_PRESENT · TID · CMD_ATTR |

Fields every transfer type shares (positions as used by TCRI "Format 1" and by the Linux
`i3c-hci` driver's v1 command layout; TCRI is the normative source):

| Bits | Field | Meaning |
|---|---|---|
| 31 | **TOC** | Terminate On Completion: 1 = STOP after this command, 0 = Repeated START into the next |
| 30 | **WROC** | Response On Completion (8.4.3) |
| 29 | **RnW** | 1 = read |
| 28:26 | **MODE** | 0–4 SDR0–4 · 5 HDR-Ternary · 6 HDR-DDR · 7 HDR-BT (if supported) / reserved |
| 20:16 | **DEV_INDEX** | DAT index |
| 15 | **CP** | Command Present: 1 = CMD holds a CCC (or HDR command code) to send |
| 14:7 | **CMD** | the CCC code (or HDR command) |
| 6:3 | **TID** | Transaction ID, echoed in the Response Descriptor |
| 2:0 | **CMD_ATTR** | type |

Type-specific fields: **DTT** (Immediate, 25:23) = how many of the 4 immediate bytes are
data (and whether byte 1 is a defining byte). **DBP** (Regular) = DW1's DEF_BYTE is sent as a
defining byte. **SRE** (Regular) = treat a **short read** as an error (code 0x7). **DLP**
(Combo) = data length position; the Combo's DW1 carries the 8- or 16-bit **(sub)offset**
for the write-then-read pattern.

> **Naming history.** v1.0 called **WROC** "ROC". Only the name changed (v1.1 onward).

### 8.4.1 Address Assignment Command

CMD_ATTR = **0x2**. This is the **only** way an HCI controller assigns Dynamic Addresses with
**ENTDAA** or **SETDASA** (§6.4). It reads the DAs (and, for SETDASA, the static addresses)
from **DAT entries** the driver has prepared.

> **SETAASA is not done this way.** SETAASA is an ordinary broadcast CCC (a Transfer Command,
> no DAT). Afterwards the driver writes each target's static address into its DAT entry's
> DYNAMIC_ADDRESS field itself.

Table 134, 64 bits:

| Bits | Field | Meaning |
|---|---|---|
| 63:32 | – | reserved, **must be 0** |
| 31 | **TOC** | 0 = Sr at end, 1 = P at end. **Must be 1 for ENTDAA.** (In practice the 8.4.1.1/8.4.1.2 procedures require 1 for both.) |
| 30 | **WROC** | 1 = always send a response. 0 is **only valid in PIO**; DMA always produces a response, so set 1. A **failure always** produces one. |
| 29:26 | **DEV_COUNT** | number of devices to assign: DAT entries **DEV_INDEX … DEV_INDEX+DEV_COUNT−1**, which must be contiguous |
| 25:21 | – | reserved |
| 20:16 | **DEV_INDEX** | first DAT entry |
| 15 | – | reserved |
| 14:7 | **CMD** | the full CCC code: **0x07 = ENTDAA**, **0x87 = SETDASA** |
| 6:3 | **TID** | tag |
| 2:0 | **CMD_ATTR** | 0x2 |

DEV_COUNT is 4 bits, so **at most 15** devices per command, even though the DAT can have 32.

The Response Descriptor's **DATA_LENGTH** is reused as a **device count** (8.5) and means
something different for each CCC, explained below.

#### 8.4.1.1 Usage for DAA with ENTDAA CCC

**Preconditions.**

- A DAT and a DCT, each with **≥ 1 entry** (more strongly recommended). If they're memory
  resident, their base registers (§7.4.19, §7.4.20) were set during init (§6.1).
- For each DAT entry to use: DEVICE = 0 (I3C), DYNAMIC_ADDRESS = the address to hand out (with
  parity), **STATIC_ADDRESS left unset** (these devices have none). In DMA mode, optionally
  set **RING_ID** to a bundle that has an IBI Status/Data ring pair (§6.6.3).
- Write **TABLE_INDEX = 0** in DCT_SECTION_OFFSET before each ENTDAA command. 0 is "strongly
  recommended". Other start values are allowed, but the controller **increments TABLE_INDEX
  on every successful assignment** and **wraps to 0** past the end. So if more devices are
  found than TABLE_SIZE − TABLE_INDEX, early DCT entries get overwritten.

**Descriptor:** CMD_ATTR = 0x2, TID = anything, CMD = **0x07**, DEV_INDEX = first entry,
DEV_COUNT = 1 (single entry) or N (contiguous run), **WROC = 1**, **TOC = 1**, DW1 = 0.

**What the controller does.**

1. It **validates the format** (CMD, TOC, WROC, reserved bits). If it doesn't match →
   **ERR_STATUS 0xA, NOT_SUPPORTED**.
2. It runs the ENTDAA modal flow: **broadcast CCC framing in SDR**.
3. Each device that wins arbitration gets the DA from the **next DAT entry in order**,
   starting at DEV_INDEX. The controller writes its PID/BCR/DCR/DA into the DCT at TABLE_INDEX
   and increments TABLE_INDEX.
4. It stops when (a) no unassigned device answers (the 7E/R header is **NACKed**: everyone has
   an address), (b) **DEV_COUNT** entries are used up, or (c) a device **fails to ACK its
   assigned address**.

Result decoding:

| ERR_STATUS | DATA_LENGTH | Meaning | Driver action |
|---|---|---|---|
| 0x0 SUCCESS | **0** | assigned **≤ DEV_COUNT** devices and **nobody is left** | done |
| 0x0 SUCCESS | **1** | assigned exactly **DEV_COUNT** and **at least one more** device is waiting | prepare more DAT entries, issue another ENTDAA |
| 0x5 NACK | – | a device **didn't ACK** its new address; the procedure stopped | DCT holds the ones that **did** succeed (partial success is possible) |
| 0xA NOT_SUPPORTED | – | malformed descriptor | fix the driver |

"At least one" is all the controller can say: arbitration only shows that **someone** is
still there, not **how many**.

**Counting successes:** read TABLE_INDEX back and subtract the value you wrote. If they're
**equal, no address was assigned** (an empty bus, or every device already has an address).
Then read each new DCT entry to learn who got which address.

> **Assignment order is not stable.** Which device gets which DAT entry depends on **who wins
> arbitration**, which depends on PID/BCR/DCR. Add a device and every later assignment can
> shift. Never assume "DAT entry 3 = the accelerometer"; always **re-read the DCT**.

> **The one-at-a-time pattern.** For a small DAT, or when you want **priority-ordered
> addresses**, run ENTDAA with **DEV_COUNT = 1** repeatedly, using a temporary DA. After each
> one, read the DCT to learn the PID/BCR/DCR, decide the device's real address (lower = higher
> IBI priority), move it there with **SETNEWDA** (a direct CCC transfer), and repeat until
> DATA_LENGTH = 0. This is the usual production flow.

#### 8.4.1.2 Usage for DAA with SETDASA CCC

For I3C targets that have a **static address** and support SETDASA.

**Preconditions.** A DAT with ≥ 1 entry (base registers set if memory resident). For each
entry: DEVICE = 0, DYNAMIC_ADDRESS = the new DA (with parity), **STATIC_ADDRESS = the
device's static address**, and RING_ID optionally (DMA). **No DCT is involved**, because
SETDASA learns nothing about the device.

**Descriptor:** CMD_ATTR = 0x2, CMD = **0x87**, DEV_INDEX/DEV_COUNT as for ENTDAA, WROC = 1,
TOC = 1, DW1 = 0.

**What the controller does.** Validate (otherwise 0xA). Then send SETDASA as a **direct CCC,
SDR**: `S 7E/W CCC=0x87 Sr SA/W DA<<1 … Sr SA'/W DA'<<1 … P`, walking the DAT entries in
order. **It stops at the first NACK.**

| ERR_STATUS | DATA_LENGTH | Meaning |
|---|---|---|
| 0x0 | 0 | every one of the DEV_COUNT devices got its DA |
| 0x5 NACK | **n > 0** | the entry at **DEV_INDEX + DEV_COUNT − n** NACKed. The **n − 1** entries after it were **never tried** and those devices still answer only to their static addresses. |

Example: DEV_INDEX = 4, DEV_COUNT = 5 (entries 4–8), result NACK with DATA_LENGTH = 3. The
failed entry is 4 + 5 − 3 = **6**. Entries 4 and 5 succeeded, 7 and 8 were skipped.

> **Why it stops instead of skipping.** After a NACK in direct framing the controller would
> have to re-establish framing (Sr + 7E) to carry on, and a NACK on a static address usually
> means a wiring or address-map problem the driver needs to see. Stopping makes the failure
> point exact and computable from one number.

### 8.4.2 Internal Control Command

CMD_ATTR = **0x7**. It controls the **controller itself**, not the bus (although some
sub-commands change how later transfers are run, and some drive bus patterns). Because it goes
through the **same queue or ring** as transfers, its effect is **in order** with the
transfers around it, which a register write can't promise.

Table 135:

| Bits | Field | Meaning |
|---|---|---|
| 63:32 | **VENDOR_SPECIFIC** | vendor-defined |
| 31:12 | **MIPI_RESERVED** | the sub-command's own fields (per MIPI_CMD) |
| 11:8 | **MIPI_CMD** | sub-command |
| 7 | **VENDOR_INFO_PRESENT** | 1 = DW1 holds a vendor-specific extension |
| 6:3 | **TID** | tag |
| 2:0 | **CMD_ATTR** | 0x7 |

| MIPI_CMD | Sub-command | Section |
|---|---|---|
| 0x0 | **NoOp** (no transfer) | – |
| 0x1 | Ring Bundle Lock/Unlock | 8.4.2.1 |
| 0x2 | Broadcast Address Enable/Disable | 8.4.2.2 |
| 0x3 | Device Context Update | 8.4.2.3 |
| 0x4 | Target Reset Pattern | 8.4.2.4 |
| 0x5 | Controller SDA Recovery / Bus Reset | 8.4.2.5 |
| 0x6 | End Transfer Termination & HDR Mode Configuration (new in v1.1+) | 8.4.2.6 |
| 0x7 | Controller Role Handoff with GETACCCR (**new in v1.2**) | 8.4.2.7 |
| 0xD | Attempt Dead Bus Recovery (**new in v1.2**) | 8.4.2.8 |
| others | reserved | – |

Every supported sub-command **other than NoOp** must have its bit set in
**INT_CTRL_CMDS_EN.MIPI_CMDS_SUPPORTED** (§7.4.16). A driver checks that mask before it sends
one; the controller rejects an unsupported one with **0xA NOT_SUPPORTED**.

> **NoOp is useful.** With WROC semantics it's a **fence**: queue a NoOp with a fresh TID and
> its response tells you every command before it has finished. (In DMA mode every descriptor
> produces a response anyway.)

> **Spec slips.** MIPI_CMD's description still says "see 8.4.2.1 through 8.4.2.5" (pre-v1.1
> text), and Table 135 calls 0x6 "Enable **Early** Termination…" while the section title
> says "**End Transfer** Termination". It's the same sub-command.

#### 8.4.2.1 Sub-Command 0x1: Ring Bundle Lock/Unlock

**DMA only, and only with more than one Ring Bundle.** It locks the ring arbiter onto **this**
bundle's Command/Response ring pair: the controller processes **only** this bundle's Transfer
Descriptors until it's unlocked (§6.6.5.2).

| Bits | Field | Meaning |
|---|---|---|
| 31:13 | – | reserved |
| 12 | **ON_OFF** | 1 = lock on, 0 = lock off |
| 11:8 | MIPI_CMD | 0x1 |
| 7:0 | common | Table 135 |

Use it for **atomic multi-descriptor sequences** that another bundle's traffic must not split.
For example a write, a Repeated START and a read, spread across several descriptors with TOC = 0.

> **Spec slip.** The prose says "while locked, the Ring Controller **shall switch to** other
> valid Ring Bundles until software unlocks". That's the opposite of a lock. §6.6.5.2 and the
> field description make the intent clear: while locked it **shall not** switch.

> **Deadlock hazard.** A lock with no matching unlock starves every other bundle (including
> their IBI-driven traffic). Make sure the driver's error path, such as a ring abort,
> **always** unlocks, and that the RTL clears the lock on ring abort/reset.

#### 8.4.2.2 Sub-Command 0x2: Broadcast Address Enable/Disable

Turns the automatic **Broadcast header** (`S 7E/W Sr`) on or off for **SDR private
reads/writes that start from a START** (bus free), as opposed to ones that follow a Repeated
START.

| Bits | Field | Meaning |
|---|---|---|
| 31:13 | – | reserved |
| 12 | **ON_OFF** | 1 = send 7E/W first, 0 = don't |
| 11:8 | MIPI_CMD | 0x2 |
| 7:0 | common | Table 135 |

This is a **per-context** version of HC_CONTROL.**IBA_INCLUDE** (§7.4.2):

- **PIO:** the context is the PIO Command Queue. The setting persists for later commands.
- **DMA:** the context is **this bundle's Command Ring**. With several bundles, the controller
  keeps **one setting per ring** and restores it when it switches back (§6.6.5.1).

Why you'd use it rather than IBA_INCLUDE: it takes effect **in line**, exactly between the
commands before and after it. A register write takes effect whenever it happens to land
relative to queued commands.

Why the header matters at all: starting with 7E/W lets **IBIs, Hot-Join and controller role
requests arbitrate** (they always lose against 7E), and protects against a target misreading
a private address. Turning it off saves 9 bits per transfer on a quiet bus.

> **Spec slip.** Table 137's caption says "Fields for **0x7E** Sub Command". It means
> sub-command **0x2** (the one that controls 7E).

#### 8.4.2.3 Sub-Command 0x3: Device Context Update

Tells the controller that the driver changed a **memory-resident** DAT entry. Only valid if the
controller has a DMA engine for Device Context **and** reports DAT TABLE_OFFSET = **0x000**
(meaning "my DAT is in your memory").

| Bits | Field | Meaning |
|---|---|---|
| 31:19 | – | reserved |
| 18:14 | **INDEX** | DAT index that changed |
| 13:12 | **OP_TYPE** | 0 = entry **added**, 1 = **removed**, 2 = **changed**, 3 = reserved |
| 11:8 | MIPI_CMD | 0x3 |
| 7:0 | common | Table 135 |

The controller **may** also refresh its cached DAT state on its own schedule; how it caches is
implementation-defined. A driver must still send 0x3, because it can't know whether the
controller's cache is current.

> **Why it exists.** For speed, a controller caches DAT entries (IBI matching has to happen
> within one SCL clock while the address arrives on the bus, so it can't wait for a memory
> read). Send the update **after** the memory write is visible (ordering: write → barrier →
> enqueue). Otherwise the controller can re-read the stale entry.

#### 8.4.2.4 Sub-Command 0x4: Target Reset Pattern

Drives the **Target Reset Pattern** (Basic §5.1.11.2), either straight away or as the closing
step of an **RSTACT** sequence (Basic §5.1.9.3.26). The full sequencing rules are in §6.15.1
(H7).

| Bits | Field | Meaning |
|---|---|---|
| 31:14 | – | reserved |
| 13:12 | **RESET_OP_TYPE** | see below |
| 11:8 | MIPI_CMD | 0x4 |
| 7:0 | common | Table 135 |

| RESET_OP_TYPE | Action |
|---|---|
| 0x0 | Drive **one** Target Reset Pattern now (the targets' default/configured action: peripheral reset or wake-up). §6.15.1.1. |
| 0x1 | reserved |
| 0x2 | **Enter the Critical Section.** Following Command Descriptors carry **RSTACT** CCCs that configure each target's reset action. If they all succeed, the controller drives **one** Target Reset Pattern. §6.15.1.2. |
| 0x3 | **Leave** the Critical Section started by 0x2. |

The **Critical Section** exists because RSTACT's configuration only holds **until the next
STOP** (or a timeout) on the target side. So the RSTACT commands and the reset pattern must
run back to back with no STOP between them and no other traffic in the middle. While in the
section the controller applies special handling and ends it early on a software error or if
the host is too slow.

#### 8.4.2.5 Sub-Command 0x5: Controller SDA Recovery or Bus Reset Procedure

Runs one of the controller-side recovery or reset procedures from Basic §5.1.10.2 (H7 §6.15.2
gives the ladder for when to use each).

| Bits | Field | Meaning |
|---|---|---|
| 31:20 | – | reserved |
| 19:16 | **SCL_SPEED** | clock rate for the procedure: I3C 0x0–0x4 = SDR0–SDR4, **0x6 = HDR-DDR speed**; I2C 0x0–0x4 = the supported I2C rates; others reserved (TCRI §7.1.1.1) |
| 15:12 | **REC_RESET_PROC** | which procedure |
| 11:8 | MIPI_CMD | 0x5 |
| 7:0 | common | Table 135 |

| REC_RESET_PROC | Procedure |
|---|---|
| 0x0 | Recover **SDA stuck Low** from an **I2C** device (clock it out, up to 9 pulses) |
| 0x1 | Recover SDA stuck Low **or High** from an **I3C SDR** transaction |
| 0x2 | Recover SDA stuck Low or High from an **HDR-DDR** transaction |
| 0x4 | **Force a STOP.** If SDA and SCL are both high, drive a START, then 7'h7E (then finish the header and STOP) |
| 0x5 | **CE2 handling** for a non-responsive target: send the **HDR Exit Pattern** after a NACKed private read/write (it unwedges a target that is stuck thinking it's in HDR) |
| 0x7 | **I3C Bus Reset** with SDA high or low, after a controller crash or unexpected controller reset |
| others | reserved |

(Table 140 cuts off option 0x4's description after "then 7'h7E, then". Check §6.15.2 and your
implementation for the exact tail.)

#### 8.4.2.6 Sub-Command 0x6: Enable End Transfer Termination and HDR Mode

New in this version. **Required** if the controller supports End Transfer Termination for any
HDR mode, or **Monitoring Devices**. It **must not be implemented** if the controller
supports neither (so the MIPI_CMDS_SUPPORTED bit tells you which).

It's the controller-side half of **ENDXFER** (Basic §5.1.9.3.25). The driver first configures
the **targets** with an ENDXFER CCC. Then, with this sub-command, it tells the **controller**
to use the **same** parameters for the following transfers.

| Bits | Field | Meaning |
|---|---|---|
| 31:24 | – | reserved |
| 23:16 | **END_XFER_CONFIG** | the parameter byte, the same as was sent with ENDXFER |
| 15:12 | **END_XFER_TYPE** | which configuration |
| 11:8 | MIPI_CMD | 0x6 |
| 7:0 | common | Table 135 |

| END_XFER_TYPE | Applies to | Matching ENDXFER defining bytes |
|---|---|---|
| 0x0 | reserved | – |
| 0x1 | following **HDR-DDR** transfers (Basic §5.2.2.3.4) | targets configured with **0xF7** / **0xAA** |
| 0x2 | following **HDR-Ternary** transfers (Basic §5.2.3.3.2) | **0x7F** / **0x55** |
| 0x3 | **Monitoring Device Early Termination** in SDR, DDR and Ternary (Basic §5.1.12.2.1) | the **controller itself sends** ENDXFER **0xFC** with this config, before the following transfers |
| others | reserved | – |

Lifetime rules:

- You may send several (different types) in one command sequence. Each must come **before**
  the bus enters the HDR mode that relies on it.
- Parameters stay in force **until the next STOP**. Then the controller reverts to its
  defaults. An implementation may provide an **extended capability** to set those defaults,
  in which case the STOP reverts to those instead of "off".
- The parameters **must match** what the targets were configured with. A mismatch means one
  side thinks the transfer ended and the other keeps going: a framing mess.

(See §6.8.6, H5, for the command-sequence picture. This descriptor is sometimes called a
"Configuration Command Descriptor".)

#### 8.4.2.7 Sub-Command 0x7: Controller Role Handoff Procedure with GETACCCR CCC

New in v1.2. **Required** if the controller supports **Standby Controller mode**. The driver
uses it to **give the Controller Role away** to a chosen Secondary Controller.

- Valid **only** in the **transitional "prepare for handoff" state** (§6.17.2, H9). Outside
  it → **0xA**.
- **Always** produces a Response Descriptor.
- It drives **GETACCCR** to the chosen device, checks the reply, and then runs the handoff
  (Basic §5.1.7.2), passing control from the Bus Controller Logic to the Secondary Controller
  Logic.

| Bits | Field | Meaning |
|---|---|---|
| 31:21 | – | reserved |
| 20:19 | **HANDOFF_RETRY** | 00 = no retry. 01 = retry **once** on any failure **except a NACK of GETACCCR**. Others reserved. |
| 18:12 | **STBY_CR_DYN_ADDR** | DA of the device that takes the role. Invalid or reserved addresses (such as 7E) are **rejected**. |
| 11:8 | MIPI_CMD | 0x7 |
| 7:0 | common | Table 135 |

Result codes (Table 143):

| ERR_STATUS | Name | Meaning |
|---|---|---|
| 0x0 | SUCCESS | the device accepted the role. The host is now **Standby Controller**, and its Secondary Controller Logic watches for **CE3** (new controller not driving the bus). Expect other interrupts for the role change too. |
| 0x5 | NACK | the device NACKed its address in the GETACCCR direct framing; handoff **cancelled** |
| 0x8 | HC_ABORTED | not used for this sub-command. You'd see it only if **some other** descriptor arrived during the transitional state. |
| 0xA | NOT_SUPPORTED | not in the transitional state |
| 0xC | GETACCCR_PARITY | right DA came back but its **parity bit was wrong**; cancelled |
| 0xD | GETACCCR_DYNADDR | the reply had the **wrong DA**; cancelled |

Note: Tables 143 and 145 call code 0x8 **HC_TERMINATED**; 8.5 and §6.13 call it **HC_ABORTED**.
Same code.

> **Why GETACCCR checks the address.** The device answers GETACCCR with **its own DA + odd
> parity**. That proves the device you picked is really there, is controller-capable and is
> willing, before you let go of the bus. A wrong address or parity means "don't hand over".
> If you did, two devices might both drive the bus, or neither would.

#### 8.4.2.8 Sub-Command 0xD: Attempt Dead Bus Recovery

New in v1.2. **Recommended** for controllers that may start on a bus where they don't know
whether an Active Controller is already present. It engages the **Dead Bus Recovery
mechanism** (§6.18, H9).

When to send it:

1. **During init, before BUS_ENABLE = 1**, when you don't know whether another Active
   Controller exists. (If Standby mode is supported, also **don't set ACR_FSM_OP_SELECT = 1**
   in STBY_CR_CONTROL first.)
2. **In Standby Controller mode**, when the host suspects the Active Controller has died
   (crashed, been disconnected, or stopped responding).

**Always** produces a Response Descriptor.

| Bits | Field | Meaning |
|---|---|---|
| 31:16 | – | reserved |
| 15 | **TRY_STANDBY** | init only: if an Active Controller **is** found, automatically engage the Secondary Controller Logic and **join as Standby Controller**. Needs Standby mode support (§6.17) as an extended capability. |
| 14:12 | **DBR_PROC** | 0x0 = **test only**: report status, never claim the role, release SDA if nobody answers. 0x1 = simple DBR: pull SDA low to test, **cancel if an Active Controller is detected**. 0x2 = use the **DBR_ENGAGE** register configuration (§7.7.6.1), which can also send an IBI, Hot-Join or other request if a controller is found. Others reserved. |
| 11:8 | MIPI_CMD | 0xD |
| 7:0 | common | Table 135 |

Result codes (Table 145):

| ERR_STATUS | Name | Meaning |
|---|---|---|
| 0x0 | SUCCESS | the DBR_PROC action was done. If DBR_PROC ≠ 0x2, **no other Active Controller was found**. |
| 0x5 | NACK | another Active Controller was found, so the claim failed |
| 0x8 | HC_ABORTED | cancelled by a controller error |
| 0xA | NOT_SUPPORTED | DBR not supported |
| 0xC | SECONDARY_ROLE | TRY_STANDBY = 1 and another controller was present, so the Secondary Controller Logic was engaged |
| 0xD | REQUEST_SENT | DBR_PROC = 0x2 and the configured IBI or Hot-Join request was sent |

> **Spec slip.** Table 145's caption is copied from Table 143 ("…Controller Role Handoff
> Procedure with GETACCCR CCC"). It's the **Dead Bus Recovery** result table.

### 8.4.3 Common Aspects of Transfer Commands

The transfer types are defined in TCRI §7.1.2. HCI adds these controller requirements:

**MODE = 0x5 (HDR-Ternary)** picks TSP or TSL from HC_CONTROL.**I2C_DEV_PRESENT**:

| I2C_DEV_PRESENT | Enter with | Mode | Why |
|---|---|---|---|
| 0 | **ENTHDR1** | **HDR-TSP** | pure bus only: TSP toggles SCL in ways I2C devices would misread |
| 1 | **ENTHDR2** | **HDR-TSL** | legacy I2C devices allowed |

So the same descriptor runs differently depending on a global register. A driver that sets
I2C_DEV_PRESENT wrong breaks Ternary on a mixed bus.

**WROC** (Response on Completion). A **failure always** produces a response, whatever WROC
says.

- **PIO:** WROC = 0 is allowed for **write-type** transfers when you don't want a response on
  success. The driver then has no "done" signal except the queue level, so **WROC = 1 is the
  normal choice**.
- **DMA:** always 1; a response is always generated (the response ring is 1:1 with the
  command ring).

**Data buffers.**

- **PIO:** data goes through the **TX/RX Data Ports** (§6.5, §7.5.3). Immediate commands are
  **write-type**, so they only use TX. The driver must keep the ports from **overflowing or
  underflowing** during the transfer (underflow on TX or overflow on RX gives error 0x6 OVL).
- **DMA:** the buffer is the one in the enclosing Transfer Descriptor; the driver allocates
  enough memory (§6.6).
- **Zero-length transfers** are for special cases such as CCCs whose only result is the
  ACK/NACK. Otherwise DATA_LENGTH should be non-zero.

**Combo transfers are optional.** HC_CAPABILITIES.**COMBO_COMMAND** (§7.4.4) = 1 if supported,
0 if not. A driver must fall back to a Regular write (TOC = 0) followed by a Regular read when
it's 0.

## 8.5 Response Descriptor

The 32-bit, **read-only** structure reporting the outcome of **one** Command Descriptor.
Read from **RESPONSE_QUEUE_PORT** (PIO) or the **Response Ring** (DMA). It's normatively in
TCRI §7.1.3; Table 146 summarises it.

| Bits | Field | Meaning |
|---|---|---|
| 31:28 | **ERR_STATUS** | result code (below; full rules in §6.13.1, H7, and TCRI §6.4.1) |
| 27:24 | **TID** | the TID of the command this answers |
| 23:16 | – | reserved |
| 15:0 | **DATA_LENGTH** | **write:** bytes **remaining** (not sent). **Read:** bytes **received**. **Address Assignment:** devices **remaining** (8.4.1.1/.2). |

| Code | Name | Meaning |
|---|---|---|
| 0x0 | SUCCESS | no error |
| 0x1 | CRC | CRC error (HDR) |
| 0x2 | PARITY | parity error |
| 0x3 | FRAME | framing error |
| 0x4 | ADDR_HEADER | address header error (for example the 7E header was NACKed or lost arbitration) |
| 0x5 | NACK | address NACKed, or a DAA assignment NACKed |
| 0x6 | OVL | receive **overflow** or transmit **underflow** |
| 0x7 | I3C_SHORT_READ_ERR | the target ended the read early and the command didn't allow short reads (TCRI §6.2.7) |
| 0x8 | **HC_ABORTED** | terminated by the controller: an internal error or an **abort** |
| 0x9 | I2C_WR_DATA_NACK / BUS_ABORTED | terminated by the **bus**: an I2C target NACKed a data byte, or (I3C) the target aborted |
| 0xA | NOT_SUPPORTED | this command or parameter combination isn't implemented |
| 0xB | – | reserved |
| 0xC–0xF | type-specific | meaning depends on the command type (see 8.4.2.7, 8.4.2.8) |

Driver rules of thumb:

- **Match by TID, not by position.** In PIO mode responses come back in completion order, and
  with WROC = 0 writes, some commands produce **no** response. Use **unique** TIDs for the
  commands in flight (there are only 16).
- **Success ≠ all your data.** A successful read can be **short** when short reads are allowed;
  always use DATA_LENGTH as the byte count.
- **A write with DATA_LENGTH ≠ 0** tells you how far it got before the failure, which you need
  to retry from the right byte.

## 8.6 IBI Status Descriptor

A 32-bit, **read-only** structure for things that happen **without** a matching command:
IBIs, Hot-Join, controller role requests, and (new in v1.2) credit updates, scheduled-command
reports, separated auto-command data, and broadcast CCCs seen in standby. v1.1 used it only
for IBIs.

**STATUS_TYPE** says what kind of event it is, and that changes how the other fields read:

| STATUS_TYPE | Name | Event | Section |
|---|---|---|---|
| 3'b000 | **REGULAR_IBI** | IBI (with or without data), **Hot-Join**, **Controller Role Request** | 8.6.2, 8.6.3 |
| 3'b001 | **CREDIT_ACK** | target IBI credit update acknowledged or dropped (§6.9.5) | 8.6.4 |
| 3'b010 | **SCHEDULED_CMD** | report from the Scheduled Commands logic (§6.16) | 8.6.5 |
| 3'b100 | **AUTOCMD_READ** | separated auto-command read data (§6.11) | 8.6.6 |
| 3'b111 | **STBY_CR_BCAST_CCC** | broadcast CCC received in standby (§6.17.3.2) | 8.6.7 |
| others | reserved | – | – |

Table 147:

| Bits | Field | Meaning |
|---|---|---|
| 31 | **IBI_STS** | how it was handled (ACK/NACK, updated/dropped …; per type) |
| 30 | **ERROR** | error or termination flag (per type). The detected errors are CRC, parity, target address NACK and broadcast-address (7E) NACK. |
| 29:27 | **STATUS_TYPE** | as above |
| 26 | – | reserved |
| 25 | **TS** | a timestamp is present |
| 24 | **LAST_STATUS** | this is the **last** descriptor for the event |
| 23:16 | **CHUNKS** | DMA: number of valid data chunks in the IBI **Data** Ring for this descriptor. Not used in PIO. |
| 15:8 | **IBI_ID** | per type; usually DA in 15:9 and RnW in 8 |
| 7:0 | **DATA_LENGTH** | PIO: bytes of IBI data for this descriptor. DMA: bytes in the **last** chunk. |

> **What changed from v1.1.** Bits 28:26 used to be **HW_CONTEXT**, a vendor field with no
> agreed encoding that nobody used. v1.2 dropped it and widened STATUS_TYPE to bits 29:27.
> Bit 26 is now reserved. Old STATUS_TYPE values (bits 28:27 = 00) keep their meaning, so a v1.1
> driver that saw "0 or 1 in bit 29" still decodes old event kinds correctly. A v1.1 driver
> that **interpreted** HW_CONTEXT now misreads the new types.

> **Spec slip.** The introductory list spells type 3'b111 as **STBY_BR**_BCAST_CCC; Table 147
> and 8.6.7 use **STBY_CR**_BCAST_CCC.

### 8.6.1 Common Usage

- **LAST_STATUS:** a payload that needs **several descriptors** (several chunks in PIO) has
  LAST_STATUS = 0 on all but the last, which has 1. The driver **must still check the
  length** (CHUNKS or DATA_LENGTH) even when LAST_STATUS = 0; a non-last descriptor still has
  data.
- **CHUNKS:** DMA only, chunks in the IBI Data Ring for this descriptor. PIO ignores it.
- **DATA_LENGTH:**
  - PIO: byte count **for this chunk**.
  - DMA: bytes in the **last** chunk only. Every earlier chunk is **full** (the
    IBI_DATA_CHUNK_SIZE from the ring setup).

So, in **DMA**: total bytes = (CHUNKS − 1) × chunk_size + DATA_LENGTH (when CHUNKS ≥ 1).
Example: chunk size 32, CHUNKS = 3, DATA_LENGTH = 5 → 32 + 32 + 5 = **69 bytes**.

### 8.6.2 Usage for Regular IBIs

STATUS_TYPE = 000.

| Field | Value |
|---|---|
| IBI_STS | **0 = ACKed**, **1 = NACKed** by the controller |
| ERROR | 0 = NORMAL (payload ended normally). 1 = **TERMINATED** by the controller, because: (a) the IBI queue/rings were **full**; (b) credit counting is on and the target **ran out of credit** mid-payload (per TERM_READ_ZERO_CREDIT); (c) with **coalesced** auto-command reporting (§6.11.3), the auto-read after the IBI hit a **CRC/parity error (HDR)**, a **target address NACK**, or a **7E NACK** |
| TS | 1 = a timestamp is part of the payload (§6.9.3) |
| IBI_ID | **15:9 = target DA**, **8 = RnW = 1** |
| DATA_LENGTH / CHUNKS | per 8.6.1 |

Any payload (MDB and following bytes) is queued as DWORDs in chunks (8.6.1).

> **Read IBI_STS = 1 as "we refused".** It happens when the DAT or global reject policy NACKed
> the IBI, and it usually comes with a DISEC to that target. It's **not** an error, but it
> tells the driver a device is still trying to interrupt even though it's being rejected.

### 8.6.3 Usage for Hot-Join Requests and Controller-Role Requests

STATUS_TYPE = 000 as well. **Bit 8 (RnW) tells them apart** from a regular IBI.

| Field | Hot-Join | Controller Role Request |
|---|---|---|
| IBI_STS | 0 = ACKed, 1 = NACKed | 0 = ACKed, 1 = NACKed |
| ERROR, TS, LAST_STATUS, DATA_LENGTH | **0** | **0** |
| IBI_ID[15:9] | **7'h02** (the Hot-Join address) | the **Secondary Controller's DA** |
| IBI_ID[8] | **0** | **0** |

Neither kind carries a payload. Decoding: RnW = 1 → regular IBI. RnW = 0 and address = 0x02 →
Hot-Join. RnW = 0 and any other address → controller role request.

### 8.6.4 Usage for Target IBI Credit Counter Updates

STATUS_TYPE = 001 (CREDIT_ACK). Only when credit counting (§6.9.5) is supported and enabled.

| Field | Update accepted | Update dropped |
|---|---|---|
| IBI_STS | **0 = UPDATED** | **1 = DROPPED** |
| LAST_STATUS | 0 | 0 |
| IBI_ID | 15:9 = target DA, 8 = 0 | 15:9 = target DA, 8 = 0 |
| DATA_LENGTH | **4** (one DWORD) | **0** |
| CHUNKS (DMA) | **1** | 0 |
| others | 0 | 0 |

The accepted case comes with **one data DWORD**: the **new credit count in bits 15:0**, zero in
31:16. It goes into the **IBI Queue** right after the descriptor (PIO, §6.9.1) or into the
matching **IBI Data Ring** (DMA, §6.9.2).

(Note LAST_STATUS = 0 even though the event is complete, an exception to 8.6.1. Decode
CREDIT_ACK by type, not by LAST_STATUS.)

### 8.6.5 Usage for Scheduled Command Execution Reports

STATUS_TYPE = 010. Only when the Scheduled Commands logic (§6.16, H8) is supported and enabled.

| Field | Value |
|---|---|
| IBI_STS | **0** always |
| ERROR | 0 = NO_ERROR, 1 = an error during the transfer |
| IBI_ID | the **context**, which depends on the handler type: HT1 → §7.7.8.6, HT2 → §7.7.9.7, HT3 → §7.7.10.9 (H10d gives the encodings) |
| DATA_LENGTH / CHUNKS | per 8.6.1 |

For a **read-type** scheduled command the read data follows in chunks.

The point: scheduled commands run **without** a Command Descriptor from the driver, so there's
no Response Descriptor to return. Their results come through the IBI path instead, already
tagged with which schedule entry produced them.

### 8.6.6 Usage for Auto-Command Read Data

STATUS_TYPE = 100. Only with auto-command enabled **and** the controller using **separated**
reporting (§6.11.3). With **coalesced** reporting, the auto-read data is appended to the
REGULAR_IBI payload instead.

**Ordering guarantee:** the first AUTOCMD_READ descriptor **always comes after** one or more
REGULAR_IBI descriptors, the ones carrying the IBI whose MDB triggered the read (a "pending
read" MDB).

| Field | Value |
|---|---|
| IBI_STS | 0 = the target **ACKed** the auto-read, 1 = **NACKed** it |
| ERROR | 0 = NORMAL. 1 = TERMINATED because: queue/rings **full**; **out of credit** (per TERM_READ_ZERO_CREDIT); **CRC/parity error (HDR)**; **7E NACK** |
| TS | **0** always |
| IBI_ID | 15:9 = target DA, 8 = **RnW = 1** |
| DATA_LENGTH / CHUNKS | per 8.6.1 |

A non-zero-length read's data follows in chunks.

(The target-address NACK isn't in this ERROR list as it is in 8.6.2: in separated mode a NACK
of the auto-read is reported in **IBI_STS = 1**.)

### 8.6.7 Usage for Broadcast CCCs Received in Standby Controller Mode

STATUS_TYPE = 111. Only when the host supports Standby Controller mode and is **currently a
Secondary Controller** (not active). The real Active Controller may send broadcast CCCs that
matter to a future controller, such as DEFTGTS, DEFGRPA, ENEC/DISEC or SETMWL. The host
captures them (§6.17.3.2):

| Field | Value |
|---|---|
| IBI_STS, ERROR, TS | **0** |
| IBI_ID | 15:9 = **7'h7E**, 8 = 0 |
| DATA_LENGTH / CHUNKS | per 8.6.1 |

The CCC's data (§6.17.3.2 says exactly which bytes) follows in chunks. This is how a standby
host keeps its picture of the bus up to date so it can **take over without rediscovering**
everything.

## 8.7 Memory Descriptor

Applies only to controllers on a memory-mapped, DMA-capable system bus that implement **at
least one** of: (A) DMA mode, (B) Device Context tables in memory, (C) Scheduled Commands
**Handler Type 3**.

One Memory Descriptor describes **one physically contiguous block**. An array of them is a
**scatter-gather list**, which a Data Buffer Descriptor with BLP = 1 points to.

Table 148, 3 DWORDs:

| DW | Bits | Field | Meaning |
|---|---|---|---|
| 0 | 31:0 | **BUFFER_PTR_LO** | lower 32 bits of the block address |
| 1 | 31:0 | **BUFFER_PTR_HI** | upper 32 bits |
| 2 | 31:16 | – | reserved |
| 2 | 15:0 | **BLOCK_SIZE** | block size in **bytes** |

(Table 148 lists BUFFER_PTR_LO's size as "21". That's a typo: the descriptor is three
32-bit words and the pointer is a full 64-bit address, so LO is **32** bits.)

Rules carried over from 8.3.1: every block **except the last** must be a **multiple of 4
bytes**. The controller pads the last one. BLOCK_SIZE is 16 bits, so one block holds at most
65 535 bytes. A larger buffer needs more entries.

> **RTL view of scatter-gather.** The DMA engine walks the list with a small state machine:
> fetch descriptor *i* (3 DW), move BLOCK_SIZE bytes in bursts, step to *i+1*, stop after
> LIST_SIZE entries or when the transfer's DATA_LENGTH is used up. The DWORD-multiple rule
> means the byte-lane packer only has to deal with a partial DWORD **at the very end** of the
> transfer.
>
> Edge cases to test:
> - a list longer than the transfer needs (stop early);
> - a list shorter than the transfer needs (the controller has nowhere to put the data:
>   OVL / error);
> - a zero-size middle block (legal, since 0 is a multiple of 4, but often mishandled).

## Check yourself

1. You want to give the next ENTDAA device DA 0x2A. What do you write to DAT DYNAMIC_ADDRESS
   (with parity)? Which DAT fields must you leave at 0?
2. An ENTDAA with DEV_INDEX = 2 and DEV_COUNT = 4 returns SUCCESS with DATA_LENGTH = 1, and
   TABLE_INDEX went from 0 to 4. What happened, and what do you do next?
3. A SETDASA with DEV_INDEX = 10 and DEV_COUNT = 6 returns NACK with DATA_LENGTH = 2. Which
   DAT entry failed, which succeeded, and which devices still answer only to their static
   address?
4. A DCT entry reads DW0 = 0x0123_4567 and DW1 = 0x0000_89AB. What's the 48-bit PID?
5. Why does the Broadcast Address Enable/Disable sub-command exist when HC_CONTROL.IBA_INCLUDE
   already does the same thing?
6. In DMA mode an IBI descriptor shows CHUNKS = 4 and DATA_LENGTH = 7, with a 16-byte chunk
   size. How many payload bytes are there, and how many IBI Data Ring entries do you advance
   past?
7. You read an IBI Status Descriptor of 0x0000_0400. Decode it.
8. A credit-update descriptor has LAST_STATUS = 0. Is more data coming?
9. Why must every scatter-gather block except the last be a multiple of 4 bytes?
10. Which two v1.2 Internal Control sub-commands always produce a response whatever WROC says,
    and which codes in 0xC–0xD can each one return?

### Answers

1. 0x2A = 0101010 has three 1s → XOR = 1 → parity = 0 → **0x2A**. Leave STATIC_ADDRESS at 0
   (ENTDAA devices have none), and DEVICE = 0 (I3C).
2. Four devices were assigned from DAT entries 2–5 (TABLE_INDEX advanced by 4, and DCT
   entries 0–3 hold their PID/BCR/DCR/DA). **At least one more** device is waiting. Prepare
   more DAT entries (unused DAs) and send another ENTDAA. Save DCT entries 0–3 first, or set
   TABLE_INDEX so they aren't overwritten.
3. Failed entry = 10 + 6 − 2 = **14**. Entries 10–13 succeeded. Entry 15 was never tried, so
   its device and the one in entry 14 still use their static addresses.
4. PID = (DW0 << 16) | DW1[15:0] = **0x0123_4567_89AB**.
5. It's **in line** with the queue: it takes effect exactly between the commands before and
   after it, and (DMA) it's kept **per ring**. A register write happens at an unpredictable
   point relative to queued commands and applies globally.
6. 3 × 16 + 7 = **55 bytes**, in **4** chunks (4 ring entries).
7. IBI_STS = 0 (ACK), ERROR = 0, STATUS_TYPE = 000, TS = 0, LAST = 0, CHUNKS = 0,
   IBI_ID = 0x04 → DA = 0x02, RnW = 0 → a **Hot-Join, ACKed**. DATA_LENGTH = 0.
8. No. CREDIT_ACK always has LAST_STATUS = 0. Check IBI_STS: if it's 0, exactly **one** DWORD
   (the new credit in 15:0) follows; if it's 1 (dropped), none does.
9. So the DMA engine never has to merge a partial DWORD from one block with the start of the
   next. Packing and padding only happen at the end of the transfer.
10. **0x7 Controller Role Handoff** (0xC GETACCCR_PARITY, 0xD GETACCCR_DYNADDR) and **0xD
    Attempt Dead Bus Recovery** (0xC SECONDARY_ROLE, 0xD REQUEST_SENT).
