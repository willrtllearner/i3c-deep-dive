# H1 · HCI overview and architecture

MIPI I3C HCI v1.2 §1–§5. What the Host Controller Interface standardises, its vocabulary,
the two operating modes (PIO and DMA), the parameters and limits, and how the HCI layers
on top of the **TCRI** (Transfer Command/Response Interface) specification.

> **How to read the HCI part of this book.** I3C Basic (B0–B22) tells you what happens
> on the **wires**. HCI tells you what a **driver** sees: registers, queues, rings and
> descriptors. The two meet in the "Bus Controller Logic", which takes a Transfer
> Command from software and turns it into I3C bus activity. If you design controller
> RTL, HCI is your **software-facing contract**. If you write drivers (e.g. Linux's
> `drivers/i3c/master/mipi-i3c-hci/`), it's your **hardware contract**.

## 1 Introduction

Platforms keep adding sensors. Without a standard host interface, every vendor would
build its own I3C controller register set and its own driver, plus side-band wires
(interrupts, chip selects, enables), costing GPIOs, pins and PCB layers. I3C already
cuts the wires (two pins, in-band interrupts, I²C compatibility, multiple
controller-capable devices). **HCI does the same for software**: it defines the system
interface exposed by hardware that implements an **I3C Primary Controller**.

### 1.1 Scope

Detailed enough to build **both** the hardware and the software of an I3C Host
Controller: an architectural overview, theory of operation, the register set and data
structures. It assumes you know the I3C spec and the **I3C TCRI** spec, and doesn't
repeat them. It's OS-agnostic, but shaped by Linux and Windows driver needs.

### 1.2 Purpose

Reduce cost by letting **one in-box OS driver** run controllers from many vendors.
Vendors can still add extensions, which appear as **additional capabilities** (extended
capabilities, H10). Audience: controller hardware designers and controller driver
developers.

## 2 Terminology

### 2.1 Use of special terms

The usual MIPI/IEEE convention: **shall** = mandatory, **should** = recommended, **may**
= permitted, **can** = possible. *Must* and *will* aren't used for requirements. Sections
are normative unless marked informative.

### 2.2 Definitions

The terms that are specific to HCI, or that HCI uses in a narrower sense than I3C does:

| Term | Meaning in HCI |
|---|---|
| **Host Controller** | the hardware implementing this spec: I3C Controller (and optionally Secondary Controller) functionality |
| **Bus Controller Logic** | the internal block that actually acts as I3C Active Controller: Tx/Rx FIFOs, clock logic, I3C and I²C control. It processes Transfer Commands from the active Command Queue/Ring and handles interrupt requests. It's inactive in Standby Controller mode. |
| **Secondary Controller Logic** | the extra logic that lets the Host Controller act as a secondary (in **Standby Controller mode**) |
| **Active Controller / Standby Controller** | the two **operating roles** of the Host Controller: holding the Controller Role, or not (but secondary-capable) |
| **Minimal Standby Controller** | an implementation with only the minimum secondary-controller features |
| **PIO Mode** | register-driven operation: software pushes everything through queue ports |
| **DMA Mode** | the controller fetches commands and data from host memory itself, using **Rings** |
| **Transfer Command** | the structure describing a bus transfer, **defined normatively in the TCRI spec** |
| **Command Descriptor / Response Descriptor** | the HCI encodings of Transfer Commands and their results |
| **Transfer Descriptor** | (DMA) a Command Descriptor plus pointer(s) to data in host memory |
| **IBI Status Descriptor** | the structure reporting one incoming IBI (or HJ, CRR, or in standby a broadcast CCC) |
| **Ring** | a driver-allocated **circular buffer** of structures in host memory, managed by the **Ring Controller** and exposed through a **Ring Header** |
| **Ring Pair / Ring Bundle / Ring ID** | Command+Response pair, IBI Status+Data pair; a bundle = one of each; numbered by Ring ID (0–7) |
| **Doorbell** | a register write telling the controller "there's new work" |
| **Device Address Table (DAT)** | the controller's table of all addressable targets (address, IBI policy, ring steering…) |
| **Device Characteristics Table (DCT)** | a **transient** table the controller fills during DAA with each new device's PID/BCR/DCR |
| **Memory Access Interface / Engine** | the internal requester and the (possibly external) DMA engine it uses |
| **Extended Capability** | an optional, discoverable register block, linked in a list |
| **Data Port** | (PIO) the register through which TX/RX payload flows |
| **Scatter-Gather List / Buffer** | a list of physically contiguous blocks forming one logical buffer |
| **Combo** | a two-phase transfer (Write+Write or Write+Read) treated as one unit, e.g. a register index then data |
| **Read-type / Write-type transfer** | a single-phase transfer where the target must ACK or refuse, then send or receive data |
| **Critical section** | a phase where only one software context owns the command interface |
| **Deep Sleep** | low power with configuration retained, not driving the bus (in standby: keeps its dynamic address, ignores the bus) |
| **I3C Target Transaction Interface** | an optional, out-of-scope extension that lets the secondary logic do more target-side transactions (private reads and writes, more CCCs) |
| **Mixed Fast / Mixed Slow and Limited Bus** | mixed buses whose I²C devices do / don't have a real 50 ns spike filter |
| **Atomic** | an ordered sequence of operations that must either run fully, stop only at designated safe points, or be cancelled entirely, with no partial continuation after an interruption |
| **DWORD / QWORD / Word** | 32 bits / 8 bytes / 16 payload + 2 parity bits (HDR-DDR) |

HCI v1.2 follows the new terminology: "Target" replaces "Slave" (the definitions are
unchanged).

### 2.3 Abbreviations

e.g., i.e., aka.

### 2.4 Acronyms

The acronyms worth noting: **AHB/AXI/AMBA** (Arm buses), **CRR** (Controller Role
Request), **DAT/DCT**, **MID** (MIPI Manufacturer ID), **MMIO**, **PIO**, **TCRI**, plus
the usual I3C set (BCR, DCR, CCC, MDB, HDR-DDR/BT/TSL/TSP, Sr, T…). Note the spec's
"HDR-BT = Bulk *Transfer*" vs Basic's "Bulk *Transport*": same mode.

### 2.5 Color coding

The spec's figures use **yellow = owned or set by software (driver)** and **gray = owned
or set by hardware (Host Controller)**, for FSM states and register fields. Keep that in
mind when reading the PIO/ring state diagrams: yellow transitions are your driver's job.

## 3 References

HCI v1.2 builds on: **I3C v1.1.1** (with errata 01/02) and **I3C Basic v1.1.1** (together
"I3C v1.1.1+"), the **I3C TCRI v1.0**, the I3C application note and FAQ, **DisCo for I3C**
(ACPI properties), Arm AMBA, PCI code/ID assignment, USB 2.0/3.2 and the **USB I3C Device
Class**, and NXP's I²C manual UM10204.

> **Version mismatch to note.** HCI v1.2 references I3C **v1.1.1**, not v1.2. Features
> new in I3C/Basic v1.2 (e.g. HDR-BT's new framing bit, the RSTACT 0x80 default) may
> not be reflected in HCI v1.2 register semantics. Where they differ, the bus behaviour
> comes from I3C; the software contract comes from HCI.

## 4 Technical Overview

I3C defines bus behaviour. Integrating an I3C controller behind a **system bus** (PCIe,
AMBA, USB…) still left every vendor inventing its own interface. **HCI** standardises it,
so common drivers become possible while vendors still innovate. Any system bus can be
used; the spec specifically addresses **PCIe-attached, AMBA-attached and USB-attached**
controllers (H12 §9).

System picture: host CPU ↔ system bus ↔ **Host Controller** ↔ I3C bus (SDA, SCL) with I3C
sensors, hubs or engines, I3C secondary controllers, and legacy I²C targets. The
controller interrupts the host **out of band** (a system interrupt).

### 4.1 Scope

- HCI defines the **software interface** exposed by the hardware, built on **TCRI**,
  which defines how the hardware responds to specific software actions. **Neither HCI
  nor TCRI defines the internal implementation.** HCI gives the required programming
  steps; implementations may need more (vendor extensions).
- **Not defined:** platform setup, the overall I3C software architecture, platform power
  management, or the platform interrupt mechanism. But HCI *does* require certain
  host-software capabilities, interaction with host power management, and support for
  receiving certain interrupts.
- **DMA Mode (optional):** uses DMA engines inside the controller subsystem to read and
  write host memory itself (if the system bus allows device-initiated access, H12 §9.1).
  Software can then queue many transactions, **not limited by the controller's internal
  FIFO sizes**.
- **PIO Mode:** if the bus can't do device-initiated access, everything is driven by host
  reads and writes to registers and internal queues. More software involvement.
- **The common core of both modes:** the **Transfer Command/Response interface**
  (host-initiated reads, writes, CCCs) is kept separate from the **IBI interface**
  (target-initiated requests).

### 4.2 I3C HCI Purpose

Standardise how platform software reaches I3C devices (and I²C devices, with the usual
I3C limits), without restricting device classes, so that OS vendors and distributors can
ship **portable drivers** and platform vendors don't have to maintain their own stacks.

### 4.3 I3C HCI Key Features

**I3C features supported:**

- 2-wire bus, push-pull up to 12.5 MHz: I²C **FM (≤400 kb/s), FM+ (≤1 Mb/s)**, **SDR**
  with broadcast and direct CCCs, and optional HDR: **DDR, TSL, TSP** (plus optional
  **ENDXFER**-based end-transfer handling).
- Roles: **Primary Controller** (initially active) and optionally **Secondary Controller**.
- Legacy I²C target coexistence and I²C messaging, multi-drop.
- Dynamic addressing: **ENTDAA**, **SETDASA/SETAASA**, and static addresses for I²C
  targets.
- **IBI**, **Hot-Join**, optional **asynchronous timestamping**.
- **CCC framing:** direct and broadcast CCCs **in SDR only**.
- **Target Reset** without extra wires: the Target Reset Pattern, with RSTACT.
- From I3C v1.1.1+: **group addressing**, **error detection and recovery**, optional
  support for **monitoring devices** that terminate transfers early.

(HDR-BT isn't listed in HCI v1.2's feature list: HCI v1.2 targets I3C v1.1.1's feature
set.)

**Controller features for software:**

- **PIO Mode** with programmable buffer thresholds for TX/RX and data buffers;
- **DMA Mode** with **scatter-gather** data buffers;
- interrupts: polling or interrupt-driven, per-source masking, a **force-interrupt
  register** for debugging;
- **Extended capabilities**, including vendor-specific ones.

### 4.4 I3C HCI Fundamental Principles

1. **Standard drivers**, owned by OS vendors and the community.
2. Support I3C's capabilities, with **excellent power management** and **deep sleep**.
3. A **scalable** architecture that reduces software work per transaction: optional
   capabilities and operating modes for control over interrupt latency and thresholds;
   **Auto-Command** and **DMA** to maximise time between software wake-ups.
4. A complete software interface: bus initialisation, configuration, and every transaction
   type in the supported modes.
5. Works on many system buses, including SoC fabrics.
6. Device enumeration flows, device operation flows (including power), PIO flows, DMA
   flows; **register definitions shared between PIO and DMA** where possible.
7. A **Command/Response model using descriptors**: simple transfers plus multi-part ones,
   extensible to future HDR modes.
8. **Scatter-gather DMA:** no buffer copies.
9. **Minimal register traffic:** *none when idle*, the minimum to queue a command, and in
   DMA mode completion status lands in **driver memory** where the interrupt handler can
   read it.
10. The essential I3C v1.1 features. (Not all optional v1.1+ features are supported
    yet.)

**Capabilities this enables:**

- **back-to-back DAA** commands offloaded to hardware;
- the **same device at different clock speeds**, chosen per transaction;
- **managed CCC framing**: broadcast and direct CCCs, including all direct variants
  (SET, GET, combinations), to one or many targets by dynamic address, or to a **group**
  (direct SET only);
- IBIs with or without MDB and payload;
- **auto-accept / auto-reject** for IBI, Hot-Join and CRR, per target through DAT entries,
  with optional **automatic NACK + directed DISEC**;
- pure and mixed buses;
- address optimisation, **abort and resume**;
- PIO for light designs, with thresholds to keep the bus busy;
- DMA with **command rings and doorbells**, multiple command/response and IBI rings
  (including IBI payload), and **interrupt coalescing**;
- **software-discoverable capabilities**.

### 4.5 I3C HCI Relationship to Other MIPI Specifications

```
            ┌──────────── HCI (this spec) ─────────────┐
software ──►│ registers · PIO queues · DMA rings · DAT │
            │ descriptors · IBI status · ext. caps     │
            └──────────────────┬───────────────────────┘
                               │ Transfer Commands / Responses   ◄── TCRI spec (normative)
                    ┌──────────▼──────────┐
                    │ Bus Controller Logic│  ◄── I3C v1.1.1+ (protocol + electrical)
                    └──────────┬──────────┘
                               ▼  SDA / SCL
   Platform description (optional): ACPI + DisCo for I3C properties
```

- The Bus Controller Logic **shall comply with I3C v1.1.1+** as a controller.
- It uses **TCRI** for the normative definition of Transfer Commands and Responses, and how
  they're processed.
- A controller can be described to the OS by an **ACPI** structure with **DisCo for I3C**
  properties (bus, controller instance, attached targets).

### 4.6 What's New in I3C HCI Version 1.2

Most additions are **optional-normative** (optional, but normative if you implement them).
TCRI is now the normative reference for the command interface.

| Change | Where |
|---|---|
| HCI v1.1 Errata 01 folded in | – |
| **Scheduled Commands:** the controller periodically issues Transfer Commands on its own schedule, with several handler options | H8 §6.16 |
| **Standby Controller mode** (Secondary Controller Logic) | H9 §6.17 |
| **Dead Bus Recovery:** test whether an Active Controller exists and choose the initial role | H9 §6.18 |
| **IBI status reporting** improvements: fields for Auto-Command results, Scheduled Command status | H11 §8.6 |
| **Target credit counting:** helps decide whether to accept target IBIs, by activity and readiness | H6 §6.9.5 |
| **Host-initiated abort of IBI payloads:** keep delivering IBI data chunks until the host says stop | H6 §6.9.4, H10 §7.4.18 |
| **PIO improvements:** separate response-queue size, extended IBI queue sizes, finer control of PIO queue state | H3 §6.5, H10 §7.5.8, §7.5.13 |
| **HDR data transfer and early termination** for HDR-DDR and ternary | H5 §6.8.6, H11 §8.4.2.6 |
| **Restructure:** Command/Response descriptor definitions and processing flows moved to the **TCRI** spec | – |

## 5 Architectural Overview (informative)

### 5.1 Interface Architecture

- The Host Controller is **optimised for the Active Controller role**, meant to be the
  **Primary Controller**. It may also offer secondary (target) functions or vendor
  functions through extended capabilities.
- The host talks to it **only through the standard register map** (H10 §7.3): initialise,
  configure, discover capabilities, enumerate targets, and drive transfers through the
  command/response interface.
- **DMA engines** (if the system bus allows) are implementation-specific and not defined
  by HCI, with one rule: **if the system bus supports 64-bit addressing, the DMA engines
  support 64-bit addresses**. Any DMA configuration goes in a vendor extended capability.

**Example implementation** (Fig. 3):

```
system bus ─┬─ Host Interface ── Registers ── Interrupt / Clock / Config
            └─ Memory Access Engine ◄── Memory Access Interface ◄── Ring Controller
                                                                       │
                                  PIO ports (Cmd · Resp · TX · RX · IBI) │
                                                     └──── MUX ─────────┘
                                                            │  (TCRI)
                                     Bus Controller Logic: Cmd/Resp processing,
                                     Tx FIFO, Rx FIFO, I3C control, I²C control
                                                            │
                                                         I3C I/O ── SDA/SCL
```

- The **MUX** selects PIO ports or the active ring bundle (and potentially other contexts,
  e.g. Scheduled Commands logic).
- I/O programming and **wake logic** are outside HCI.

**How each mode feeds the Bus Controller Logic:**

- **PIO:** software writes PIO registers, and no memory access interface is needed. Software
  must **pace TX writes** so large writes neither overflow the TX FIFO nor run it dry
  mid-transfer, and **drain RX in time** so reads aren't cancelled for overflow (H3).
- **DMA:** software writes entries into a ring's circular buffer, and **the difference
  between the controller's internal dequeue pointer and the host's enqueue pointer** means
  "work pending". The memory access interface fetches the descriptors (each has a memory
  pointer), streams TX data into the FIFO, drives the transfer, and writes RX data back to
  host memory (H4).

### 5.2 General Information

- **Active Controller mode:** the command/response interface is live and the Bus Controller
  Logic is the active controller. With optional secondary support, there's also **Standby
  Controller mode** (H9).
- **Up to 32 devices** per bus instance, limited by the **DAT size** (discoverable).
- **PIO:** one **Command Port**, one **Response Port**, one **IBI Port** (plus the data
  port). The command and response ports front the TCRI command and response queues. The IBI
  port reads the **IBI queue**, which holds IBI Status Descriptors and IBI data DWORDs in
  sequence.
- **DMA:** **up to 8 ring bundles**, each with a Ring Header, a Command/Response ring pair
  and an IBI ring pair. **Only one bundle is active at a time**: the ring controller
  arbitrates which bundle's commands to process next, and the others stay static. **IBIs are
  steered per target to a bundle** by the DAT entry's ring ID.

**Table 1, parameters and limits:**

| Parameter | Hardware max | Software range | Notes |
|---|---|---|---|
| **DEVICES** | 32 | 1–32 | limited by DAT_SECTION_OFFSET's TABLE_SIZE. **Only entries with a valid dynamic address are used; 7'h00 = unused.** Some implementations use the DAT only for IBI-capable devices (for auto-accept/reject by address). |
| **BUSES** | 15 | – | one Bus Controller Logic per bus. More buses via the **Multi-Bus Instance** extended capability (H10 §7.7.4). |
| **PORTS_PIO** | one set: Command, Response, Data, IBI | – | one interface to one Bus Controller Logic (TCRI). Present if PIO_SECTION_OFFSET ≠ 0. A single **data port** serves TX and RX. |
| **RINGS_DMA** | 8 | 0–8 | present if RING_HEADERS_SECTION_OFFSET ≠ 0. Hardware reports MAX_HEADER_COUNT_CAPABILITY in RHS_CONTROL; software limits with MAX_HEADER_COUNT. |

### 5.3 Command Interface

A controller supports **at least one** of PIO and DMA.

| If it supports | It must have |
|---|---|
| **PIO** | the PIO registers section (H10 §7.5); a **non-zero PIO_SECTION_OFFSET**; PIO interrupt routing to the host |
| **DMA** | a ring controller with 1–8 ring bundles, each with its Ring Header registers; 1–8 ring header offsets in the Ring Headers section (H10 §7.6); a memory access interface using DMA engines; a **non-zero RING_HEADERS_SECTION_OFFSET**; ring-bundle interrupt routing |

- Both modes are **transports** for the **same Transfer Commands and Responses**. Only the
  plumbing differs. Software queues commands individually or in ordered sequences (H6
  §6.12), and the Bus Controller Logic processes them per TCRI.
- **PIO and DMA are mutually exclusive.** Select with **HC_CONTROL.MODE_SELECTOR**, which is
  **read-only while the controller is ENABLED**: clear **BUS_ENABLE** first to switch.
  - In HCI v1.0, the mode was *implied* by how many ring headers were enabled (none = PIO,
    one = DMA). Since v1.1, MODE_SELECTOR replaces that. **Drivers for v1.1+ controllers
    must use MODE_SELECTOR.**
- **PIO:** the queues are exposed as registers (Command, Response, RX data, TX data, IBI).
  Writing a valid Transfer Command to the command queue causes bus activity. Reading the
  response queue tells the controller the response was consumed. No host memory is
  allocated. Queue sizes are fixed by the implementer; software sets **thresholds**.
- **DMA:** the controller exposes ring headers. Each defines a command/response ring pair and
  an (optional) IBI ring pair in **driver-allocated memory**. The driver can queue a batch
  and ring the doorbell once. More timing flexibility, and **interrupt coalescing** on
  responses.
- DMA uses the **Transfer Descriptor** (H11 §8.3), which wraps the **Command Descriptor**
  (§8.4). Results come back as **Response Descriptors** (§8.5).

**Table 2, queues and rings:**

| Queue/ring | PIO | DMA | PIO interface | DMA interface | Notes |
|---|---|---|---|---|---|
| Command | queue | ring | Command Descriptor | **Transfer Descriptor** (Command Descriptor + data buffer pointer(s)) | |
| Response | queue | ring | Response Descriptor | Response Descriptor | |
| RX data | queue | – | RX data port | data buffer pointer(s) | |
| TX data | queue | – | TX data port | data buffer pointer(s) | |
| IBI status | queue | ring | IBI port | IBI Status Descriptor | PIO: **one queue for status and data** (H6 §6.9.1). DMA: per bundle, if initialised. |
| IBI data | queue | ring | (same) | raw data | DAT entries steer each target's IBIs to a bundle |

In **standby** mode the IBI queue/rings also capture certain **broadcast CCCs** sent by the
active controller (H9 §6.17.3.2).

### 5.4 Rings Overview (DMA Mode)

- The ring controller issues memory requests through the memory access interface,
  **concurrently for several bundles**, and buffers them so it can drive transfers as TX data
  becomes ready, and write RX data back.
- **Slow host memory?** The ring controller may make the Bus Controller Logic **stall SCL**
  (within the I3C clock-stalling rules, B21), or **pause this bundle and serve another**. It
  tries hard not to cancel or truncate transfers. In **HDR**, if it can't fetch the next
  command in time to keep the HDR session going, it may **exit HDR and re-enter later**,
  replacing the Restart Pattern.
- DMA is available if the Ring Headers section exists (non-zero offset), and is used if
  MODE_SELECTOR says so. Switching to PIO is allowed only while DISABLED, **after all rings
  are drained and every ring header is DISABLED**.

**A ring bundle:**

- **Command/Response pair** (required): host-initiated transfers and their status. When the
  bundle is active, these feed the TCRI command and response queues.
- **IBI pair** (optional): IBI Status ring + IBI Data ring.
  - Usually allocated in every enabled bundle.
  - **Bundle 0's IBI pair must be set up to receive Hot-Join requests.**
- Up to 8 bundles; software can limit the number (RHS_CONTROL).
- Data: one contiguous **data buffer**, or a **scatter-gather list** (buffer list pointer,
  BLP = 1).
- Rings are **single-segment** (each is a simple table).

```
Command Ring (N × Transfer Descriptor)         Response Ring (N × Response Descriptor)
 ┌─────────────────────────────────┐           ┌──────────────┐
 │ Cmd Desc Lo | Cmd Desc Hi        │           │ Resp Desc    │
 │ BLP=0 | IOC | Block Size         │──► data buffer (contiguous)
 │ Data Buffer Ptr Lo/Hi            │           │ Resp Desc    │
 ├─────────────────────────────────┤           │ …            │
 │ Cmd Desc Lo | Cmd Desc Hi        │           └──────────────┘
 │ BLP=1 | IOC | Block Size         │──► scatter-gather list ──► blocks…
 │ Data Buffer List Ptr Lo/Hi       │
 └─────────────────────────────────┘
```

**IBI rings** carry every target-initiated request (IBI, Hot-Join, CRR), and in standby,
broadcast-CCC data. Each IBI Status Descriptor's **data length** advances the read
position in the IBI Data ring. Status and data rings are **separate memory regions**
(possibly scatter-gather, H2 §6.2.1).

**IBI rings and routing:**

- A bundle may skip its IBI pair. If **no** bundle has one, incoming requests can't be
  received, so the Bus Controller Logic **auto-NACKs and broadcasts DISEC**.
- **Active mode:** at least one bundle needs an IBI pair.
- IBIs from a target go to the bundle in its **DAT RING_ID**.
- **Hot-Join requests, and IBIs from targets without a DAT entry, go to bundle 0.** If bundle
  0 has no IBI pair, they're lost.
- **Standby mode:** the broadcast-CCC notifications go to the bundle named by
  **STBY_CR_CONTROL.BCAST_CCC_IBI_RING**. If that bundle has no IBI pair, they're lost.
- An unused IBI pair has invalid base addresses and **IBI_STATUS_RING_SIZE = 0,
  CHUNK_COUNT = 0** in IBI_SETUP.

**IBI data ring full** (IBI payload, including Auto-Command data, doesn't fit). Either:

- **terminate or abort:** report only what was received, with **LAST_STATUS = 1** (the
  driver should enlarge the IBI data buffers or service IBIs faster); or
- **stall SCL:** raise **IBI_READY_STAT** so the driver can consume the partial payload. The
  status has **LAST_STATUS = 0**, and the payload is **partial until a later descriptor with
  LAST_STATUS = 1** arrives.

### 5.5 Extended Capabilities

Optional register blocks that add functionality or improve the implementation (e.g. better
hardware identification). An **Extended Capability Pointer** at a fixed location in the
capability/operation registers points to the first structure. Each starts with a header
`{Capability ID, Length}`, and the next starts right after it. Drivers walk the list **in
order** (H10 §7.3.2).

### 5.6 Target Device Support Model

#### 5.6.1 I3C Devices

The controller must support **all I3C-compliant devices** (per TCRI §5.6.1), but **not
necessarily every bus speed or optional mode**. What's missing shows in
**HC_CAPABILITIES** (e.g. **HDR_TS_EN**, **HDR_DDR_EN**).

#### 5.6.2 I2C Devices

- I²C **targets** may share the bus; **I²C controllers may not**.
- I²C targets use **out-of-band interrupts**: no IBIs from them.
- Reads and writes to I²C targets look like I3C transfers to software (TCRI §5.6.2).
- If any I²C device is present, **HC_CONTROL.I2C_DEV_PRESENT** must say so (so the
  controller uses mixed-bus timing, B13).

> **RTL view of H1.** If you build an HCI controller, its block diagram is Fig. 3:
> register file (H10), PIO queue ports (H3) and/or ring controller + DMA requester (H4),
> a MUX into one TCRI-style command/response engine, and the I3C bus engine (this
> course's `i3c_ctrl` is that last block). The HCI chapters that follow specify every
> interface *above* it.

## Check yourself

1. Why can't PIO and DMA be enabled at the same time, and how do you switch modes on a
   v1.1+ controller?
2. A target without a DAT entry sends an IBI in DMA mode. Which ring receives it, and
   what if that ring isn't configured?
3. What does the controller do when the IBI data ring fills in the middle of a payload?
   What tells the driver the payload is complete?
4. Which specification normatively defines the Command Descriptor format in HCI v1.2?
