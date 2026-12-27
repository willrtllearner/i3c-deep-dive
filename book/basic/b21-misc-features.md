# B21 · Monitoring, D2D, controller clock stalling, alternative electricals (F007–F010)

I3C Basic v1.2 §6.8–§6.11. Two placeholders (F007, F008) and two features that *are* in
Basic: **SDR controller clock stalling** (F009) and the **low-voltage / high-capacitance
electrical profile** (F010) used by DDR5 SPD buses.

## 6.8 F007: Monitoring Device

| Field | Value |
|---|---|
| Feature ID | F007 |
| Version | 1, last updated in I3C v1.2 |
| In I3C Basic | **no** |

A monitoring device is a passive bus observer (e.g. a protocol analyser or a "bus
watchdog" device). The full spec adds features such as early termination of transfers;
the section is withheld from Basic. Basic devices are still allowed to *observe* the bus
(any device can), but there's no standard monitoring protocol.

## 6.9 F008: D2D Tunneling

| Field | Value |
|---|---|
| Feature ID | F008 (the status table misprints it as "F005") |
| Version | 1, last updated in I3C v1.2 |
| In I3C Basic | **no** |

Device-to-device tunnelling (one target sending data to another through the controller, by
the D2DXFER CCC) is withheld from Basic. Two things to remember: the F002 (ternary) and
F003 (HDR-BT) status tables list it as **incompatible** with them, and a Basic controller must cope
with full-I3C targets that might try to use it (B18 §6.5.3.3.9).

## 6.10 F009: Controller Clock Stalling

| Field | Value |
|---|---|
| Feature ID | F009 |
| Version | 1, last updated in I3C v1.2 |
| In I3C Basic | **yes** |

### 6.10.1 Scope and purpose (informative)

Implementing F009 means all *shall*s of §6.10.3, any *may*s, and (recommended) the
*should*s.

### 6.10.2 Technical overview (informative)

**In SDR**, the controller may **stall** (hold SCL **low** longer than normal), but **only
at four specific, short-lived points**. Why it might want to:

1. **timing control:** precise absolute or relative timing of a message to one or all
   targets;
2. **internal synchronisation:** part of the controller's system waking up, changing state,
   or otherwise needing time mid-transaction.

The cost: less bus capacity, and **more IBI latency** for everyone.

> Not to be confused with **I²C clock stretching** (a *target* holding SCL low). I3C
> targets never touch SCL. Only the controller can stall, and only at these points.

### 6.10.3 Technical specification

The controller stalls by **holding SCL low** during one of:

| # | Point | Section | Recommended max stall |
|---|---|---|---|
| 1 | I3C/I²C transfer, **ACK/NACK** phase | 6.10.3.1 | **100 µs** |
| 2 | write data, **parity (T) bit** | 6.10.3.2 | **100 µs** |
| 3 | I3C read, **T-bit** | 6.10.3.3 | **100 µs** |
| 4 | DAA, **first bit of the assigned address** | 6.10.3.4 | **15 ms** |

- **Absolute maximum stall: 15 ms** (SCL low), any point.
- Use the **shortest stall possible**: the table values are the recommended limits.
- **After the stall**, the next SCL rising edge follows **normal SDR (or I²C) rules**: rise
  time, SDA set up before the rise, the next bit, and so on. If the controller ends the frame
  after the stalled bit with a STOP, normal STOP timing applies.
- Stall **only when necessary and unavoidable**. Controller **data sheets should give their
  SCL stall parameters** so system designers can budget for them.

> **Why these four points?** In every one, SCL is low and the **next SDA owner is
> already decided**, and the bit in progress is **stable**: an ACK held by the target (open
> drain), a parity bit driven by the controller, a T-bit whose high/low meaning was set
> before the low phase (B3), or the DAA address bit the controller is about to drive. Holding
> SCL low there changes no bit's meaning. Stalling *anywhere else*, e.g. in the middle of a
> target's read data, would leave targets with timing they can't rely on.

#### 6.10.3.1 I3C/I2C Transfer, ACK/NACK Phase

Stalling during the ACK/NACK bit (Fig. 162: target on open drain, controller driving SCL
push-pull and extending the low phase) lets the controller:

- give the target time to get ready to receive (write) or send (read);
- handle **underrun/overflow on legacy I²C** transfers;
- **decide whether to ACK or NACK an incoming IBI or CRR**, e.g. after looking up the
  address;
- give a target time to prepare data for a **direct GET** CCC.

#### 6.10.3.2 Write Data Transfer, Parity Bit

Between bytes of an SDR write, stall in the **low period of the parity bit** for write
**underrun** (no next byte yet). (Fig. 163: controller push-pull, SCL low extended.)

#### 6.10.3.3 I3C Read Transfer, Transition Bit

Between bytes of an SDR read, or before terminating, stall in the **low period of the
T-bit** for read **overflow** (nowhere to put the data yet). The figures cover every T-bit
case:

| Fig. | Case |
|---|---|
| 164 | T = 1 (more data) → stall → next read byte |
| 165 | stall → STOP |
| 166 | T = 0 (target ended) → stall → Repeated START |
| 167 | T = 1, controller aborts → stall → Repeated START |
| 168 | T = 1 → stall → Sr then STOP |

Look carefully at where the T-bit's *value* is set: the **target** drives it push-pull
during the low phase, and the stall comes **after** the target has done so. The controller's
takeover follows the B3 §4.3.2.3.4 rules once SCL rises (or before its own Sr/STOP edge).

#### 6.10.3.4 Dynamic Address Assignment, First Bit of Assigned Address

In ENTDAA, after the 64 arbitration bits (C1–C64, ending with DCR[0]), the controller may
stall during the **low period of the first bit of the assigned address** (DA[6]). This gives
it time to **pick an address from the winner's BCR and DCR** (e.g. a priority policy).
That's why this point gets **15 ms**: firmware may be in the loop.

> **RTL note.** In this course's controller, every bit is paced by the bit engine's
> `cnt` timer (`rtl/i3c_ctrl_biteng.sv`). A stall is just "**don't advance from the SCL-low state until a ready
> signal arrives**", gated to these four states only. Add an assertion that SCL is never
> held low longer than 15 ms and is only extended in those four states. The bus monitor
> can then flag illegal stalls by other controllers. In the DAA case, the stall is
> naturally where the address-assignment callback runs.

## 6.11 F010: Alternative Electrical Specifications

| Field | Value |
|---|---|
| Feature ID | F010 |
| Version | 1 (**new in I3C v1.2**) |
| Incompatible with | none |
| In I3C Basic | **yes** |

### 6.11.1 Scope and purpose (informative)

A device implementing F010 may choose **any of the subsections of 6.11.2** as an
**alternative** to the standard electrical spec (§4.3.11, B13). For each subsection
chosen it implements every *shall*, any *may*s, and (recommended) the *should*s. So **F010
can override parts of §4.3.11**.

Purpose: let I3C's protocol be used where the standard electricals are impossible or
unsuitable, typically where **another standards body** sets the electricals. The upper
protocol layers stay the same.

Vendors and other bodies may also extend or deviate from the content protocol (custom
CCCs, other discovery and configuration methods). That's allowed, but such devices may
become usable **only** for their intended use case.

### 6.11.2 Technical specification

Alternative electricals are optional and meant for special buses. **The MIPI I3C WG
strongly recommends the standard electricals** (§4.3.11) for general-purpose devices,
unless there's a compelling reason.

#### 6.11.2.1 Low Voltage / High Capacitive Load I3C Use Cases

For **lower-voltage, higher-capacitance (> 50 pF) buses**. Such buses **may not reach
12.5 MHz**. These figures were in Basic v1.1.1 and earlier, and are aimed at the **JEDEC
DDR5 SPD bus** (memory-module sideband). MIPI hasn't fully validated them for general
use.

| Parameter | Symbol | Condition | Min | Typ | Max |
|---|---|---|---|---|---|
| Operating voltage | VDD | | 0.95 V | **1.0 V** | 1.05 V |
| Input low | VIL | | −0.3 V | | 0.3 V |
| Input high | VIH | (relative to typ VDD) | 0.7 V | | 1.05 V |
| Schmitt hysteresis | Vhys | | 0.1·VDD | | 0.4·VDD |
| Output low | VOL | IOL = **4 mA** | | | 0.3 V |
| Input leakage (input-only pin) | Ii | −100 mV < Vi < VDD | −5 µA | | 5 µA |
| Pin capacitance | Ci | | | | 5 pF |
| Capacitance mismatch between pins | ΔC | | | | 1.5 pF |
| Output high (push-pull) | VOH | IOH = −3 mA | 0.75 V | | |
| Open-drain pull-up (legacy mode) | Rp | tr = 120 ns, Cb = 100 pF | (VDD − VOL)/4 mA | | tr / (0.8473 · Cb) |

**Where 0.8473 comes from:** an RC rise crosses 30 % VDD at t1 = 0.3567·RC and 70 % at
t2 = 1.2040·RC, so the 30→70 % rise time = **0.8473·RC**. Hence Rp(max) = tr / (0.8473·Cb).

**Worked numbers:** Rp(min) = (1.0 − 0.3) / 4 mA = **175 Ω** (about 188 Ω at VDD = 1.05 V).
Rp(max) = 120 ns / (0.8473 × 100 pF) ≈ **1.42 kΩ**. **Rp(min) is set by VIL**: the 4 mA pull-down must
still reach VIL against the pull-up.

Notes:

- **For high-capacitance buses, switch the open-drain pull-up off during push-pull.** It
  can be internal, a current source, an external resistor driven from a pin, or a mix. The
  effective resistance (open-drain pull-up + high-keeper) must let a target **pull SDA low
  within tDIG_L** at the adjusted clock, and let SDA **rise within trDA** (B13 §4.3.3.1).
- **SCL is never open drain.**
- A **weak pull-up** is still needed for **controller handoff** (B18: the overlap uses
  pull-ups on both devices).

> **Why DDR5 matters for I3C Basic.** The JEDEC SPD5 hub on every DDR5 DIMM is an I3C
> Basic target that falls back to I²C. That's one of the most widely deployed uses of
> I3C. Its 1.0 V signalling, multi-DIMM capacitance and mixed I²C/I3C operation are why
> this profile exists. The protocol rules from B1–B14 apply unchanged.

## Check yourself

1. Why can't the controller stall in the middle of a target's read data byte?
2. Why does the DAA stall point get 15 ms when the others get 100 µs?
3. With VDD = 1.0 V, Cb = 100 pF and a required 120 ns rise, what's the usable Rp
   range? What happens at Cb = 200 pF?
4. Why must the open-drain pull-up be switched off during push-pull on a
   high-capacitance bus?
