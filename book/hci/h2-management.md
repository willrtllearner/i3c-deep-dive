# H2 · Controller management, memory, devices and addressing

MIPI I3C HCI v1.2 §6.1–§6.4. The driver's life cycle for a Host Controller
(initialisation, teardown, reset, power), how the controller reaches host memory
(64-bit pointers, scatter-gather), and how devices are tracked (DAT/DCT), enumerated,
detached and addressed (ENTDAA, SETDASA, SETAASA, groups).

## 6 Theory of Operation

> **Framing.** §6 describes the controller's behaviour as a set of flows: initialisation, initial
> enumeration, request handling, error handling, event handling, Hot-Join and
> re-enumeration, power suspend/resume, and de-initialisation. Some run in parallel, and
> synchronisation points are called out. Unless stated otherwise, everything assumes
> **Active Controller mode**; Standby is in H9.

## 6.1 Host Controller Management

### 6.1.1 Host Controller Initialization

Precondition: coming out of a hardware or software reset (perhaps after power-up). The
recommended driver sequence:

| # | Step | Registers |
|---|---|---|
| 1 | Check the **register map version** | HCI_VERSION |
| 2 | Find the **DAT** and **DCT**. **TABLE_OFFSET = 0 → not in registers: the driver shall allocate Device Context memory** for it. (The controller may require DAT/DCT in driver memory if the system bus allows; then entries may be accessed by other request types and not appear in the register map, and **the controller must be told about DAT changes with an Internal Control command**.) | DAT_SECTION_OFFSET, DCT_SECTION_OFFSET |
| 3 | Which **transports** exist: RING_HEADERS_SECTION_OFFSET = 0 → **no DMA**; PIO_SECTION_OFFSET = 0 → **no PIO** | RING_HEADERS_SECTION_OFFSET, PIO_SECTION_OFFSET |
| 4 | Read **capabilities** | HC_CAPABILITIES |
| 5 | (Optional) Walk the **extended capabilities** list until a header with **CAP_ID = 0x00**; each structure's size (offset to the next, in DWORDs) is **CAP_LENGTH** | EXT_CAPS_SECTION_OFFSET, EXTCAP_HEADER |
| 6 | (DMA) Number of ring headers supported | RHS_CONTROL.MAX_HEADER_COUNT_CAPABILITY |
| 7 | (DMA) For each bundle: read the **descriptor sizes** (XFER_STRUCT_SIZE, RESP_STRUCT_SIZE, IBI_STATUS_STRUCT_SIZE), allocate rings, program **BASE_LO/BASE_HI** for every enabled ring | CR_SETUP, IBI_SETUP, RH_*_RING_BASE_* |
| 8 | (DMA) Number of bundles to use: MAX_HEADER_COUNT ≤ capability | RHS_CONTROL |
| 9 | (PIO) Read the **queue sizes**, set the **thresholds** | QUEUE_SIZE, ALT_QUEUE_SIZE, QUEUE_THLD_CTRL, DATA_BUFFER_THLD_CTRL |
| 10 | (DMA) **Ring sizes**: RING_SIZE (CR), IBI_STATUS_RING_SIZE, CHUNK_SIZE, CHUNK_COUNT (IBI); allocate and point (H4 §6.6.1) | CR_SETUP, IBI_SETUP |
| 11 | **Enable**: pick MODE_SELECTOR (if both modes exist), then set **BUS_ENABLE** | HC_CONTROL |
| 12 | **Interrupts**: status and signal enables | INTR_STATUS_ENABLE, INTR_SIGNAL_ENABLE |
| 13 | (PIO) PIO interrupt enables, then **ENABLE**, then **RS** (run/stop) | PIO_INTR_STATUS_ENABLE, PIO_INTR_SIGNAL_ENABLE, PIO_CONTROL |
| 14 | (DMA) For each bundle: **ENABLE** (the driver **shall not change** base pointers or sizes when enabling), interrupt enables, then **RS** | RH_CONTROL, RH_INTR_STATUS_ENABLE, RH_INTR_SIGNAL_ENABLE |

Controller side: it exposes the register map and **waits for BUS_ENABLE**. Then it reads
whatever limits the driver set (e.g. **MAX_HEADER_COUNT**) and sizes its internal
resources accordingly. It **may power-gate** unused functions until the next
initialisation.

> **Pattern to notice: ENABLE then RS.** For PIO queues and ring headers alike,
> *ENABLE* means "configuration is valid, allocate resources" and *RS* (run/stop) means
> "start processing". Configuration is frozen between the two. Linux's mipi-i3c-hci driver
> follows exactly this order.

### 6.1.2 Host Controller De-Initialization

1. clear **HC_CONTROL.BUS_ENABLE**;
2. (DMA) for each running bundle, clear **RH_CONTROL.RS**;
3. (DMA) for each enabled bundle, clear **RH_CONTROL.ENABLE**;
4. (DMA) free ring memory;
5. (PIO) clear **PIO_CONTROL.RS**, then **ENABLE**.

### 6.1.3 Host Controller Reset

The whole controller is reset with **RESET_CONTROL**; in DMA mode each bundle can also be
reset on its own via RH_CONTROL. Sequence:

1. clear BUS_ENABLE;
2. (DMA) read RHS_CONTROL.MAX_HEADER_COUNT (how many bundles are enabled);
3. (DMA) for each running bundle: clear RS → **wait for the interrupt**;
4. (DMA) for each enabled bundle: clear ENABLE → **wait for the interrupt**;
5. (PIO) clear PIO_CONTROL.RS, then ENABLE;
6. set **RESET_CONTROL.SOFT_RST**, then **poll until it self-clears** or
   **HC_INTERNAL_ERR_STAT** is flagged.

(Compared with de-initialisation, reset adds the "wait for interrupt" handshakes, because
the controller must confirm each ring has actually stopped before the soft reset.)

### 6.1.4 Power Management

Power management is **system-specific** (bus, OS, platform), so HCI can't say everything.
Its principles:

- PM support should **not limit normal functionality**.
- **Idle on the host link (PCIe, USB) doesn't mean the controller is idle.** It may need a
  minimum power state to keep processing **queued commands** or to receive **IBIs**. So it
  may manage its own link state, or send a **remote wake** when an unexpected bus event
  (e.g. a target interrupt) arrives. Its interface logic must know about queued work and
  incoming events.
- **Forced into a low-power state it can't wake from?** It **shall automatically NACK** all
  Hot-Join requests, IBIs and CRRs, even ones that would normally be accepted.
- Driver expectations: controller-initiated PM is **autonomous** (no driver involvement).
  The driver may manage power manually by disabling or resetting the controller (and then
  re-initialises it). The driver **shall** work with the OS PM framework to keep the
  controller powered enough to process queued work and respond to bus events.

#### 6.1.4.1 Power Management in Standby Controller Mode

A controller with secondary support has to stay responsive to handoff preparation (B18):
the active controller checks whether the secondary needs re-syncing after deep sleep.

- It **shall try to monitor the bus** for signs the active controller wants to pass the
  role.
- If **STBY_CR_CONTROL.AC_FSM_OP_SELECT** is set, or it has sent a **CRR**, the Secondary
  Controller Logic **shall stay active**, answer the active controller's CCCs, and capture
  **DEFTGTS / DEFGRPA** broadcasts into the IBI queue/rings (H9 §6.17.3.2).
- If AC_FSM_OP_SELECT is **not** set, it **shall answer GETSTATUS format 1 with bits[7:6] =
  `11`**: it may not take part in handoff preparation, because its host hasn't allowed it.
- If it supports PM, it **shall support GETSTATUS format 2 / PRECR**, the definitive sign
  that the active controller is checking whether it needs re-syncing. **From the ACK of
  that CCC it should stay awake**, and **shall decline system attempts to put it into low
  power on idleness** where possible. The **driver must keep the system awake too**: it's
  part of the re-sync flow.
- If an **unavoidable** PM event or link transition puts it, or its host, into a state from
  which it can't finish re-syncing or commit to being active, then the secondary logic
  **shall**:
  - decline GETACCCR;
  - NACK further handoff-preparation CCCs;
  - make itself unavailable for the role;
  - answer GETSTATUS format 1 with **bits[7:6] = `11`**.

## 6.2 Host System Memory Access

With DMA, the controller exposes **LO/HI pairs of 32-bit registers** that together form
**64-bit base pointers** to driver-allocated memory. It **shall support up to 64-bit
addressing**.

| Pointer pair | Points to |
|---|---|
| **DEV_CTX_BASE_LO/HI** | **Device Context** (DAT and/or DCT in memory) |
| per ring header: **RH_CMD_RING_BASE_LO/HI** | Command ring |
| **RH_RESP_RING_BASE_LO/HI** | Response ring |
| **RH_IBI_STATUS_RING_BASE_LO/HI** | IBI Status ring |
| **RH_IBI_DATA_RING_BASE_LO/HI** | IBI Data ring |
| per Scheduled Commands instance with **Handler Type 3**: **SCHEDULE_BUF_BASE_LO/HI** | Schedule Buffer (H8) |

### 6.2.1 Scatter-Gather for Host System Memory

For fragmented physical memory, a controller may let these regions themselves be
scatter-gathered (beyond the standard per-transfer data scatter-gather). Advertised in
**HC_CAPABILITIES**:

| Capability bit | Allows fragmentation of |
|---|---|
| **SG_CAPABILITY_DC_EN** | Device Context |
| **SG_CAPABILITY_CR_EN** | Command and Response rings |
| **SG_CAPABILITY_IBI_EN** | IBI Status and IBI Data rings |

- The ring SG bits apply to **all** bundles: SG registers exist for every ring header or
  for none. Each ring's SG register is configured individually, alongside its LO/HI pair.
- With SG on, the base pointer points to a **physically contiguous list of Memory
  Descriptors**, each describing one contiguous chunk. The setup register has **BLP = 1**
  (buffer list pointer) and **LIST_SIZE** = number of entries. With BLP = 0, the pointer is
  the memory itself.

| Purpose | Capability | Base pointer + SG register | List entry |
|---|---|---|---|
| Device Context | SG_CAPABILITY_DC_EN | DEV_CTX_BASE_LO/HI + **DEV_CTX_SG** | Memory Descriptor |
| Command ring | SG_CAPABILITY_CR_EN | RH_CMD_RING_BASE + **RH_CMD_RING_SG** | Memory Descriptor |
| Response ring | SG_CAPABILITY_CR_EN | RH_RESP_RING_BASE + **RH_RESP_RING_SG** | Memory Descriptor |
| IBI Status ring | SG_CAPABILITY_IBI_EN | RH_IBI_STATUS_RING_BASE + **RH_IBI_STATUS_RING_SG** | Memory Descriptor |
| IBI Data ring | SG_CAPABILITY_IBI_EN | RH_IBI_DATA_RING_BASE + **RH_IBI_DATA_RING_SG** | Memory Descriptor |
| Schedule Buffer | implied by Handler Type 3 | SCHEDULE_BUF_BASE + **SCHEDULE_BUF_DESCR** | Memory Descriptor |

Notes:

- Ring SG is **optional**. But any DMA-capable controller **implicitly supports standard
  SG for transfer data** (the data buffer descriptor's buffer-list-pointer option, H11
  §8.3.1). Older HCI versions required that, and it's still the baseline.
- Handler-Type-3 scheduled commands imply SG for each schedule buffer.
- Implementers should check their DMA engine can really do SG for the extra regions before
  claiming these capabilities.

## 6.3 Device Management

The controller manages I3C and I²C devices, and **automatic responses** to bus events
such as interrupt requests (see also TCRI §6.1).

### 6.3.1 Device Attach, Enumeration, and Initialization

After initialisation, the driver enumerates the bus. Core rules:

- The controller **shall support DAA**, driven by an **ENTDAA** command from the driver
  (a Command Descriptor).
- **Every device taking part in DAA gets one DAT entry.** The driver fills
  **STATIC_ADDRESS** (only for devices it knows have one). **DYNAMIC_ADDRESS shall be set**
  in every valid entry as part of DAA.
- Then software may use **SETDASA** (direct), **SETAASA** (broadcast) and/or **ENTDAA**:
  - SETDASA/SETAASA rely on knowing the static addresses in advance;
  - ENTDAA: **the first device to win arbitration gets the dynamic address in the DAT
    entry at DEV_INDEX**, the next one the next entry, and so on. The order is set by DAT
    contents, the starting index and bus arbitration priority. The driver may address only
    a subset.
- **The DCT is filled only by ENTDAA.** After SETDASA/SETAASA, software reads BCR, DCR and
  PID with separate transfers if it needs them.

**Example flow** (Fig. 7):

1. The driver gets platform data. For the N devices with static addresses, it fills DAT
   entries including STATIC_ADDRESS; for the M without, DAT entries without one.
2. Option 1: **SETDASA** commands for indexes 1…N. Option 2: one **SETAASA**. (Then
   optionally query BCR/DCR/PID.)
3. **ENTDAA** command for indexes N+1…N+M → hardware runs DAA and **writes each device's
   BCR, DCR and PID into the DCT** → interrupt → the ISR exposes each device so its driver
   can load (matched by PID).

**The driver's enumeration steps:**

1. **Check sizes:** DAT TABLE_SIZE / ENTRY_SIZE (bounds the number of devices); DCT
   TABLE_SIZE / ENTRY_SIZE (**bounds how many devices one ENTDAA command can assign**).
   (Step 1 calls the DCT the "Device Context Table"; elsewhere it's the Device
   Characteristics Table.)
2. DAT entries for **static-address** devices, then queue the assignment commands (§6.4.2).
3. DAT entries for **non-static** devices, then queue ENTDAA commands (§6.4.1).
4. Address changes: queue **SETNEWDA** as an **Immediate Data Transfer Command** (a normal
   CCC, not an Address Assignment command), then check the response's **ERR_STATUS**.

**When DAA doesn't go to plan** (missing or not-ready devices may shift addresses so a PID
ends up with an unintended address): fix individual devices with **SETNEWDA**, or reset
everything with **RSTDAA** and redo DAA, or reset targets with the **Target Reset
Pattern**.

**Address-assignment flows** (Fig. 8): SETDASA → wait → check status; SETAASA → wait →
populate the DAT for the known devices; ENTDAA → wait → check status → the DCT has the
devices. Because **SETAASA is sent as an ordinary broadcast-CCC Transfer Command**, the
response can only report limited errors (e.g. **ERR_STATUS 0x4**, ADDR_HEADER, if 7E got
no ACK).

**Hot-Join:**

- The controller **shall** handle Hot-Join requests **automatically** (ACK or NACK) according
  to **HC_CONTROL.HOT_JOIN_CTRL**.
- It conditionally notifies the host with an **IBI Status Descriptor** whose **IBI_ID =
  {7'h02, RnW = 0}** (bits[15:9] = 0x02, bit[8] = 0).
- If it NACKed, it notifies only if **IBI_NOTIFY_CTRL.NOTIFY_HJ_REJECTED** is set.
- It **doesn't distinguish standard vs passive Hot-Join**: any valid IBI from 7'h02/W is a
  Hot-Join.
- **Software's response:** add **one new DAT entry**, give it an initial **DYNAMIC_ADDRESS**,
  and issue an **Address Assignment command (ENTDAA)** pointing at that entry
  (**DEV_INDEX**, **DEV_COUNT**).

**Which address a transfer uses** (commands name targets by **DAT index**):

| Target | Address used |
|---|---|
| I3C device | its **dynamic address** (if defined), except: **SETDASA** → always the **static** address; **ENTDAA** → the DAA procedure itself (the DAT entry's DYNAMIC_ADDRESS is what gets assigned); **broadcast CCCs** (including SETAASA) → **no DAT entry** used |
| I²C device | always its **static address** |

- The driver **shall not change a DAT entry's dynamic address while the device is Addressed**,
  except after a **successful SETNEWDA**.
- Address Assignment commands have **no MODE field**: the controller picks the speed itself.
  **SETDASA/SETAASA → push-pull; ENTDAA → open-drain.**
- **I²C devices** don't take part in DAA. Their DAT entries: **DEVICE = I²C**, and
  **STATIC_ADDRESS** as set by the bus designer.

### 6.3.2 Device Detach, Reset, and Power Management

- **A controller can't tell when a device leaves** (unplug or power-down). On an unexpected
  detach, **the DAT is not altered** and the address stays reserved. The driver can recycle
  the entry by running an Address Assignment command on that index (maybe with
  re-discovery). On a **graceful removal**, software **shall clear** the entry.
- A device that joins or comes out of reset waits for a dynamic address. Once it has one,
  it answers all transfers to it.
- A device may be power-gated or **detached**. If it **keeps its address** while detached
  (**Offline Capable**, BCR[3]), it can come back with the same address. If it loses it, it
  re-enumerates normally.
- **Device state FSM** (Fig. 9): unattached → (HJ/DAA) **Addressed** ⇄ detached or
  power-gated (address retained → straight back to Addressed; lost → re-enumerate).
- **Offline-capable devices may not answer immediately**: software should allow **retries
  and longer timeouts**. To HCI they're still "Addressed".

### 6.3.3 Device Context

- **DAT:** every device that can be a command target, even if it's currently detached or
  not responding. DAT entries also hold the **automatic interrupt-response controls**.
- **DCT:** **transient**, filled by the controller during ENTDAA. It can be **much smaller**
  than the DAT, and entries are **reused**, so **the driver shall copy each DCT entry into
  its own per-device context**.
- **Association:** a DAT entry and a DCT entry belong together if their **DYNAMIC_ADDRESS
  fields match**.

**Auto-disable of IBIs and CRRs:**

| Mechanism | Who re-enables |
|---|---|
| DAT **CRR_REJECT** set → CRRs auto-NACKed (+ disabled on the target) | **software**, with **ENEC** |
| DAT **IBI_REJECT** set → IBIs auto-NACKed (+ disabled) | **software**, with **ENEC** |
| **Target IBI credit counting** (H6 §6.9.5): IBI NACKed because the target's credit is 0 | **the controller automatically sends ENEC** once the credit counter is incremented (driver writes **TARGET_CREDIT_N**) |

Flow (Fig. 10): the driver sets auto-disable in the DAT (and optionally reject
notifications in **IBI_NOTIFY_CTRL.NOTIFY_CRR_REJECTED / NOTIFY_IBI_REJECTED**). When a
request arrives, the hardware reads the DAT, NACKs, **disables the target's events itself**
(DISEC), and, if notification is on, **queues an IBI status entry** and raises an
interrupt. Teardown: clear the DAT bits and notifications, then software sends **ENEC** to
let the target request again.

> **Why auto-reject exists.** Without it, a misbehaving target could flood the bus
> with IBIs, waking the host each time. With auto-reject + auto-DISEC the controller
> silences it in hardware: one NACK, one DISEC, and at most one notification.

## 6.4 Device Addressing

- **Address Assignment Command** (H11 §8.4.1) → **ENTDAA** or **SETDASA**.
- **Immediate Data Transfer Command** (TCRI §7.1.2.1) → **SETAASA** (it's a broadcast), and
  **SETNEWDA**.
- After a successful SETNEWDA, **software must update the DAT entry before queueing anything
  else for that device**. In DMA mode, IBIs from the device's **new** address arriving before
  the update **go to bundle 0** (no matching DAT entry yet).
- **RSTDAA** resets everyone's dynamic address; DAT entries then need reusing or updating.
- **I²C static addresses must be protected.** The host **shall not** assign any of them to an
  I3C device by DAA, nor **SETNEWDA** an I3C device onto one.

### 6.4.1 Dynamic Address Assignment with ENTDAA

For I3C targets without static addresses, following the I3C bus-initialisation sequence:

- each target has **its own DAT entry**: **DEVICE = I3C**, **RING_ID** (DMA: which bundle
  receives its IBIs), **DYNAMIC_ADDRESS** = preferred address;
- steps:
  1. queue **Address Assignment** command(s) for ENTDAA (H11 §8.4.1.1);
  2. wait (poll or interrupt) and check **ERR_STATUS**;
  3. for each success, **read PID, BCR, DCR from the DCT** entries. These are **transient**,
     so save them before the next ENTDAA. Each such DCT entry's DYNAMIC_ADDRESS **equals**
     the DAT entry it came from.
- Success → a Response Descriptor with **SUCCESS**.
- **NACK results:**
  - a NACK on **7E/R** during ENTDAA = no more devices want an address;
  - if some were assigned: **DATA_LENGTH** = the number of **remaining** (unassigned) entries,
    so **0 < DATA_LENGTH < DEV_COUNT**;
  - if none were assigned: **DATA_LENGTH = DEV_COUNT**.
- A NACK on **7E/W before the ENTDAA CCC** (no I3C device answered the CCC header) →
  **ERR_STATUS = 0x4 (ADDR_HEADER)** (H7 §6.13.1.1).
- Later address changes: SETNEWDA via an Immediate Data Transfer Command.

> **Worked example.** DEV_INDEX = 4, DEV_COUNT = 5 (DAT entries 4–8 prepared). Three
> devices answer, then 7E/R gets a NACK. Response: ERR_STATUS = NACK, **DATA_LENGTH = 2**.
> Entries 4, 5, 6 were assigned (read DCT entries for those addresses); entries 7 and 8 are
> still free for the next Hot-Join.

### 6.4.2 Using Static Addresses

For I3C targets with static addresses:

- each gets its own DAT entry. For SETDASA, the DAT entry **must** contain the static
  address in advance. Fields: DEVICE = I3C, RING_ID (DMA), DYNAMIC_ADDRESS = preferred
  address.
- **SETDASA:** one DAT entry per known device with **STATIC_ADDRESS**, then **Address
  Assignment** command(s) for SETDASA (H11 §8.4.1.2), then wait and check ERR_STATUS.
- **SETAASA:** DAT entries for the known devices, then **one Immediate Data Transfer
  Command** with the broadcast SETAASA (a standard CCC), then wait and check ERR_STATUS.
- SETDASA success → SUCCESS. **NACK on SETDASA** → the static address is absent, not ready,
  or missed the CCC.
- A NACK on **7E before SETAASA or SETDASA** → **ERR_STATUS 0x4 (ADDR_HEADER)**.
- SETAASA success → conditionally a SUCCESS response, like any broadcast CCC. **SETAASA
  can't report per-device results.**
- Then SETNEWDA if needed.

### 6.4.3 Grouped Addressing

Active-controller software manages groups with ordinary **Transfer Commands** (H5 §6.7),
and **tracks group assignments itself**. Groups share the address space with dynamic
addresses, so **avoid collisions**.

| Action | CCC |
|---|---|
| add a device to a group | direct **SETGRPA** to its dynamic address |
| remove devices from a group | direct **RSTGRPA** to a dynamic address **or to the group address** |
| disband all groups | broadcast **RSTGRPA** |

- **Write-type transfers** to a group work like those to any dynamic address, but **each group
  needs its own DAT entry**, and software shall only queue group writes once that entry
  exists.
- **Read-type transfers to a group are forbidden** (I3C: groups are write-only).

> **Driver data model in one line:** `DAT[i] = {DEVICE type, STATIC_ADDRESS,
> DYNAMIC_ADDRESS, RING_ID, IBI/CRR policy…}`; commands name targets by **i**; the DCT
> is a scratch area read right after each ENTDAA; groups are just extra DAT rows
> (write-only).

## Check yourself

1. Why must ring-header base pointers and sizes not change between ENABLE and RS?
2. ENTDAA with DEV_COUNT = 3 returns NACK with DATA_LENGTH = 3. What happened?
3. A device successfully receives SETNEWDA, but the driver hasn't updated the DAT yet when
   the device sends an IBI. Where does the IBI go in DMA mode?
4. Why must the driver copy DCT entries into its own memory immediately?
