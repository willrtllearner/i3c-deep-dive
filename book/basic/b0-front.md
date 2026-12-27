# B0 · Preface, structure and terminology

I3C Basic v1.2 preface, §1 and §2. What I3C Basic is relative to full I3C, how the
specification is organised, the problems I3C was designed to solve, and the
vocabulary. The capitalised terms have precise meanings, and the rest of the book
uses them exactly as defined here.

## Preface: I3C Basic and full I3C

- **I3C Basic is a feature-reduced subset of MIPI I3C**, freely downloadable without
  MIPI membership. Its patent terms are **RAND-Z** (royalty-free) among parties that
  sign up, with a reciprocity condition: to benefit, you must license others on the
  same terms. Those terms only bind the parties that agreed (listed in an annex),
  so implementers still make their own IP risk assessment.
- In I3C Basic, "I3C", "I3C Device" and "I3C Bus" mean both I3C and I3C Basic. It
  also includes every published erratum and many clarifications planned for the
  full spec. In practice it's often the *more precise* document.
- **Left out of I3C Basic:** synchronous and asynchronous (modes 1–3) timing control,
  monitoring-device early termination, device-to-device tunnelling, the ternary HDR
  modes (TSP/TSL), and multi-lane for SDR and HDR-TSP. Their section numbers stay as
  placeholders, so numbering matches the full spec.
- v1.2 of I3C Basic updates v1.1.1. Annex A lists the changes to §4. I3C Basic
  devices interoperate with full-I3C devices on everything they share; a full-I3C
  controller must not expect non-Basic features from a Basic target.

## 1 Structure of this specification (informative)

| Part | Content |
|---|---|
| Preface, §1, §2 | introduction, terms |
| §3 | technical overview (informative) |
| §4 | **required elements**: SDR protocol, electrical, timing (B1–B13) |
| §5 | assigned values (B14) |
| §6 | **optional features**, each in its own subsection with an ID (F001…F010) (B15–B21) |
| Annex A | changes to §4 in this version |
| Annex B | syntax for summarising what a product implements |
| Annex C | communication formats |
| Annex D | where each SDR error type can occur |
| Annex E | controller state machines (DAA, Hot-Join, controller role request flows) |
| Annex F | typical protocol waveforms |

### 1.1 Managing optional element combinations

Because the optional features combine in so many ways, the spec is modular:

- the cover table shows which separable blocks (§4 and each optional feature)
  changed in this version;
- **each block has its own version number and change history**, and unchanged blocks
  are marked, so you can tell whether a new spec version affects your product;
- each optional feature lists the features it is **incompatible** with;
- **Annex B** gives a concise syntax for datasheets to state exactly which optional
  features a part implements, which makes parts comparable.

> **Design note.** Put the Annex B summary line in your IP's documentation and in
> a read-only register or GETCAPS-reachable form. Integration teams use it to
> check controller/target compatibility before tape-out.

## 2 Introduction

I2C made multi-drop connection of peripherals cheap, but mobile systems pushed it
too far: fragmentation into I2C, SPI and UART for bandwidth; extra GPIOs per device
for interrupts, sleep and reset; more buses meaning more pins, traces and power;
plus interoperability trouble. **I3C was designed to fix performance, power,
side-band pins (interrupt, reset), interoperability, bus management and
stuck-bus/error handling**, on two wires, while staying backward compatible with
I2C targets.

A typical system: an I3C Primary Controller (often in the host), possibly an
SDR-only one; secondary controllers; I3C sensors, hubs and smart devices; and
legacy I2C targets.

### 2.1 Scope and purpose (informative)

**In scope:** interface protocols and commands; electrical specifications (timing,
voltage levels); support for device classes (e.g. sensors).

**Out of scope:** mechanical, system and device-internal implementation; ESD
structures; system power management; use-case data formats (other than bus
management CCCs).

### 2.2 I3C key features (informative)

Two goals dominate: **minimum energy per bit moved, and minimum pins.** Feature list:

- two-wire serial bus up to **12.5 MHz push-pull**;
- coexistence with legacy I2C targets (with limits), I2C messaging, static addresses
  for I2C devices, **dynamic addressing** for I3C devices;
- SDR messaging, and optional HDR modes: **HDR-DDR** and **HDR-BT** (TSP/TSL only in
  full I3C);
- multi-drop with physical and virtual devices; multi-controller;
- **in-band interrupts, Hot-Join, grouped addressing, target reset without extra
  wires**;
- timing control (only partly in Basic); multi-lane (partly in Basic);
- not in Basic: monitoring-device early termination, device-to-device tunnelling.

**What the efficiency figures show.** The spec compares modes under fixed
assumptions: devices close together with no wire delay, 4 µA leakage per wire, 90 Ω
drivers, 50 pF bus, 12.5 MHz clock, 1.8 V, a 2833 Ω open-drain pull-up, random data.
The take-aways:

- **Bit rate:** SDR delivers several times I2C Fm+ (1 MHz) effective throughput;
  HDR-DDR roughly doubles SDR, because data moves on both edges.
- **Energy per kB:** I2C at 1 MHz costs several times more energy per effective kB
  than I3C SDR, mostly because open-drain pull-ups burn current on every low bit and
  the transfer takes longer. HDR-DDR cuts it further.
- **Multi-lane HDR-BT** scales almost linearly: dual lane about 2x and quad lane about
  4x single-lane throughput (on the order of 100 Mbps quad).

The exact values are in the spec's §2.2 figures; treat them as relative guidance
for the stated conditions.

> **Design note.** The energy argument is why push-pull matters. A pull-up
> resistor sinks current whenever SDA is low, while push-pull only spends
> C·V² per edge. When comparing an I3C design with an I2C one, model both
> resistive and dynamic power.

### 2.3 Terminology

#### 2.3.1 Use of special terms

MIPI follows the IEEE style rules:

| Word | Meaning |
|---|---|
| **shall** | mandatory; no deviation permitted |
| **should** | recommended, but not required (should not = deprecated, not prohibited) |
| **may** | permitted |
| **can** | possible or capable (statement of fact) |
| must / will | **not** used for requirements: "must" describes unavoidable situations, "will" states facts |

All sections are normative unless marked informative. Voltage and frequency values
in informative sections are typical values.

> **Review tip.** When the book says "required", it maps to a *shall* in the spec.
> In design reviews, trace every *shall* in §4 to an RTL feature, a test, or an
> explicit, documented deviation.

#### 2.3.2 Definitions

The terms that matter most for design (in the spec's own sense, paraphrased):

| Term | Meaning |
|---|---|
| Active Controller | the device currently holding the Controller Role |
| Arbitrable | subject to arbitration (the header after a START) |
| Bus Free / Available / Idle | lines quiet for tCAS (pure) or tBUF (mixed) / ≥ tAVAL / ≥ tIDLE after a STOP (B4) |
| Bus Turnaround | the receiver takes over the bus to respond |
| Clock-to-Data Turnaround (tSCO) | time from an SCL edge at the target to it starting to drive SDA |
| Controller / Target | the device roles; "Master"/"Slave" are deprecated names with identical meaning |
| Controller Role Request | a controller-capable device asks to become Active Controller, using an IBI-style request |
| CRC-5 / CRC-16 / CRC-32 | x⁵+x²+1 (HDR-DDR); x¹⁶+x¹⁵+x²+1 (USB/IBM style); the standard 32-bit polynomial (HDR-BT option) |
| Data Transfer Coding | the contract for extending a mode over extra data lanes (multi-lane) |
| Dynamic / Static Address | assigned at bus initialisation / fixed |
| Failsafe | pad leakage doesn't increase when unpowered (matters for Hot-Join devices) |
| Flow Element | an HDR structured element (Word, Block) used to frame a transfer |
| Frame | START, address(es), data, STOP |
| High-Keeper | weak pull-up holding a line high while its drivers are high-Z |
| Hot-Join (Request) | joining a running bus; the request uses the reserved address 7'h02 |
| I3C Basic Device / I3C Device | meets I3C Basic only / meets I3C Basic or an interoperable full I3C version |
| Legacy I2C | I3C supports I2C **targets**, not I2C controllers |
| Message | a packetised communication between devices (START/Sr to Sr/STOP in SDR) |
| Minimal Bus | one controller and one target with the reserved address 7'h01 |
| Mixed Fast / Mixed Slow Bus | I2C devices with / without a true 50 ns spike filter on SCL |
| Multi-Lane | extra data lanes besides SDA |
| Offline Capable | may disconnect from or ignore the bus (BCR[3]) |
| Open Drain / Push-Pull | active pull-down only (with pull-up) / active pull-down and pull-up |
| Park | drive high before a turnaround so the other side may pull low (or the keeper holds it) |
| Peripheral | the logic implementing the I3C protocol, including FIFOs and the internal interface |
| Primary Controller | the device that initialises the bus and becomes its first Active Controller |
| Pure Bus | only I3C devices |
| Read / Write Segment, Segment | HDR flow elements forming a read/write to one target or group (usually in a direct CCC) |
| Repeated START (Sr) | a START without an intervening STOP |
| Routing Device vs Bridge Device | a router buffers and relays between I3C buses (not transparent); a bridge converts to another protocol |
| Secondary Controller | controller-capable device that starts as a target and can accept the role |
| Spike Filter | input filter removing pulses < 50 ns (I2C tSP) |
| Stall | the controller holding SCL low temporarily |
| START Request | a target pulling SDA low to make the controller issue a START |
| T-Bit | the redefined 9th bit (parity on writes, end-of-data on reads) |
| Target Reset | in-band reset using a pattern derived from the HDR Exit Pattern |
| Termination Marker | an element or pattern ending a flow element, segment or broadcast-CCC message in HDR |
| Virtual Target / Virtual Target Detect | one physical device presenting several targets / finding which ones share peripheral logic |
| Word | 16 payload bits + 2 parity bits (HDR-DDR) |

#### 2.3.3 Abbreviations

ACK/NACK, High-Z (driver neither sources nor sinks), PHY, **Sr** (Repeated START),
**T** (transition bit), HDR-TSx (TSP and/or TSL).

#### 2.3.4 Acronyms

The usual set: BCR, DCR, CCC, CRC, **CRR** (Controller Role Request), D2DT, DDR,
HDR, IBI, ML (multi-lane), **MID** (MIPI Manufacturer ID), OD, PUR (pull-up
resistor), **SRFF** (state-retention flip-flop), and bus/interface names (AXI, OCP,
SPI, UART, LIN). Note **LSB/MSB = byte**, **LSb/MSb = bit**.

### 2.4 References

#### 2.4.1 Informative references

The I3C Application Notes (General Topics v1.1; Virtual Devices and Virtual Targets
v1.0) are the most useful companions: they explain BCR usage, virtual-target design
and system guidance the spec leaves out. Also listed: the MIPI I3C web page, the
v1.1.1 → v1.2 diff, the previous I3C Basic v1.1.1, the I2C specification (NXP
UM10204) and USB 3.1 (for CRC-5).

#### 2.4.2 Normative references

Binding companions: the **DMTF MCTP I3C transport binding** (for MCTP-over-I3C,
which uses the pending-read MDB), the **MIPI Manufacturer ID** registry, the **DCR**
registry, **Debug over I3C v1.1**, the **MDB** registry, and the **SETBUSCON** registry.
The registries are normative, so the current registry content, not a printed
table, is authoritative.

## Check yourself

1. A colleague writes "the target will ACK its address" in an RTL requirement. Why
   is that wording a problem in a spec-derived document?
2. Name three features you'd lose by choosing I3C Basic over full I3C, and say which
   one matters for a DDR5 SPD hub.
3. Why is the Mixed Fast Bus a different configuration from a Mixed Slow Bus, rather
   than just a speed setting?
