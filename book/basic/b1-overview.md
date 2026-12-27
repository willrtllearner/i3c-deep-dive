# B1 · Technical overview and device roles

This chapter covers I3C Basic v1.2 §3 (informative overview), §4 (the "required
elements" contract), §4.1, §4.2 and the opening of §4.3. Read it as the map for
everything else: which messages exist, who may drive which wire, and which
features a device may skip.

## 3 Technical overview

I3C is a two-wire, bidirectional, multi-drop bus with **exactly one Active
Controller at any moment**. It keeps I2C's electrical shape (two wires, START /
STOP, 7-bit address + RnW + ACK) so that many I2C targets can share the wires,
and adds:

- **SDR mode**: I2C-like messages at up to 12.5 MHz using push-pull drive, plus
  two families of built-in messages: *broadcast* CCCs (to every I3C target) and
  *direct* CCCs (to one target).
- **HDR modes** (optional): HDR-DDR (data on both SCL edges, about 2x SDR) and
  HDR-BT (bulk transport, 1/2/4 data lanes). The ternary modes HDR-TSP/TSL exist
  only in full I3C, not in I3C Basic.
- **Target-initiated requests** through the arbitrable address header: In-Band
  Interrupts, Hot-Join, and Controller Role Requests.
- **Role changes**: the Controller role can be handed to another controller-capable
  device.

Annex F of the spec has annotated example waveforms for every mode. They are the
fastest way to check your mental model against reality once you have read B3.

### 3.1 I3C fundamental principles

**Two wires, more meanings than I2C.** SDA is always bidirectional data. SCL is
the clock in SDR, HDR-DDR and HDR-BT, but in the (non-Basic) ternary modes SCL
also carries data. This is why every target needs an HDR Exit detector that
tolerates both lines moving together (see B12).

**Five message types share the bus**:

| Type | Who starts it | Addressing |
|---|---|---|
| I2C-like SDR private transfer | Controller | target's dynamic address (optionally after 7E) |
| Broadcast CCC | Controller | 7E/W + CCC code with bit 7 = 0 |
| Direct CCC | Controller | 7E/W + CCC code with bit 7 = 1, then Sr + target address(es) |
| HDR transfer | Controller | 7E/W + ENTHDRx, then mode-specific framing |
| Legacy I2C transfer | Controller | the I2C device's static address |
| START request (IBI, CR, Hot-Join) | **Target** | its own address (or 7'h02) in the arbitrable header |

**The frame model.** Everything happens inside a *frame*: START → one or more
messages separated by Repeated STARTs → STOP. A *message* runs from a START or
Sr to the next Sr or STOP. Frames are bordered by I2C-style bus management;
the payload inside can be SDR or HDR.

**The header after a START is arbitrable.** That single design choice is what
makes interrupts in-band: any target with a pending request can drive its
address in the same open-drain header the controller is sending, and the
wired-AND decides. Headers after a Repeated START are *not* arbitrable. That
asymmetry comes back in almost every later chapter (collisions, livelock
avoidance, CCC framing).

> **RTL note.** Your target needs to know whether a header follows START or Sr.
> Track an `in_frame` flag set on START and cleared on STOP; a START with
> `in_frame=1` is an Sr. The reference target does exactly this (`rtl/i3c_tgt.sv`).

### 3.2 I3C Controller and Target devices

A device can be controller-only, target-only, or both, but a dual-role device is
always *configured* as one or the other at a time. Exactly one device on the bus
is initialised as controller: that is the **Primary Controller**, the first
Active Controller and the only one that does bus initialisation. "Active
Controller" is a state, not a role you can read from BCR.

| Device type | Role | Meaning |
|---|---|---|
| Controller | Primary Controller | initialises the bus; supports SDR + at least one HDR mode |
| Controller | SDR-only Primary Controller | same, no HDR |
| Controller | Secondary Controller | controller-capable, starts life as a target |
| Controller | SDR-only Secondary Controller | same, no HDR |
| Target | I3C Target | supports SDR + at least one HDR mode |
| Target | SDR-only Target | SDR only |
| Target | I2C Target | legacy device, no I3C capability |

Note the naming trap: in the role table, "I3C Target" (no prefix) implies HDR
support. A target with no HDR is formally an *SDR-only Target*.

#### 3.2.1 I3C Controller device

The Active Controller:

- sends most CCCs and is the **only** device allowed to send I2C messages;
- generates SCL in SDR, HDR-DDR and HDR-BT (a target may optionally drive SCL for
  HDR-BT reads);
- **manages the pull-up structures** (open-drain pull-up and high-keeper, B4);
- assigns dynamic addresses (SETDASA, SETAASA, ENTDAA, including after Hot-Join);
- arbitrates and services START requests: IBIs, Hot-Join, Controller Role Requests;
- supports legacy I2C targets and SDR mode.

The spec's block diagram splits a controller into a bus-management block
(configuration registers, a pseudo-random number generator, dynamic address and
priority allocation, IBI/Hot-Join management, packet generator) and a PHY
(clock/data recovery, SDA and SCL drivers with pull-up control). Compare that
with the reference RTL's split: `i3c_ctrl` (bus management) and
`i3c_ctrl_biteng` (PHY timing), plus the testbench's pull-up model.

#### 3.2.1.1 I3C Controller device roles

Every controller supports one of the two Primary roles and optionally one of
the two Secondary roles. Only one device on a bus is ever the Primary
Controller, and that responsibility cannot be handed over: what can be handed
over is the *Active Controller* function.

#### 3.2.2 I3C Target device

- Earlier spec versions quoted "maximum 11 targets". v1.2 drops the fixed number:
  the real limit comes from trace length, per-device capacitance and the mix of
  I2C and I3C devices, because those set the achievable clock rate.
- A target listens for all broadcast CCCs and the direct CCCs addressed to it,
  always supports SDR, and follows the controller's clock (except optional
  target-clocked HDR-BT reads).
- It must support **at least one** dynamic address method: SETDASA, SETAASA or
  ENTDAA. (B5 explains why "only SETDASA" is a portability risk.)
- Optional: IBIs, Hot-Join, Controller Role Requests (secondary controllers
  only), any HDR modes.

#### 3.2.2.1 I3C Target device roles

Two target roles: *I3C Target* (SDR + at least one HDR mode) and *SDR-only I3C
Target*. The I2C Target role exists in the table but is irrelevant to an I3C
Basic target.

---

## 4 Required elements

Section 4 is a **contract**: every I3C Basic device implements everything in
it. Optional features live in Section 6 and each one has an ID (F001 HDR-DDR,
F003 HDR-BT, F004 Secondary Controller, …).

### 4.1 Scope and purpose

Nothing in §4 is optional. If your product datasheet claims I3C Basic
compliance, a reviewer can hold every "shall" in §4 against it.

### 4.2 Technical overview

- SDR is the default mode. It is used to enter every other mode and state, for
  CCCs and IBIs, and for turning an I2C-addressed device into an I3C one by
  giving it a dynamic address.
- SDR is close enough to I2C that I3C devices and many I2C **targets** (never I2C
  controllers) can coexist. I3C targets are designed to ignore I2C traffic, and
  most I2C targets never see I3C traffic because their 50 ns spike filter hides
  the short SCL high pulses (B3, §4.3.2.4).
- HDR modes are optional, but **entering and leaving HDR is mandatory knowledge
  for everyone**: after an ENTHDRx, an SDR-only device ignores everything until
  the HDR Exit Pattern. That rule is what lets HDR and SDR-only devices share a
  bus.

### 4.3 Technical specification

The bus is always initialised and configured in SDR mode. The rest of §4.3 is
split into: bus configuration (B2), bus communication (B3), bus conditions (B4),
initialisation and DAA (B5), Hot-Join (B6), IBI (B7), CCCs (B8, B9), SDR error
handling (B10), target reset (B11), HDR tolerance (B12) and electrical/timing
(B13).

## Check yourself

1. Why can't a header that follows a Repeated START carry an IBI? What would
   break if it could?
2. A dual-role device is the Active Controller and wants to hand over. Which
   role does it hold afterwards, and what in its BCR changes? (Trick question.)
3. Your target supports only SETDASA. Under what system conditions is that
   acceptable, and where will it fail? (Answer in B5.)
