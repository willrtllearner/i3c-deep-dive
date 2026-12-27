# B13 · Electrical and timing

I3C Basic v1.2 §4.3.11. Voltage levels, drive strength, capacitance, pull-up
sizing, legacy I2C requirements and the SDR/HDR timing parameters, with the
reasoning a designer needs to budget a real bus.

## 4.3.11 Electrical specifications

### 4.3.11.1 DC I/O characteristics

Two drive modes share the SDA pin: **push-pull** (totem-pole driver, high speed)
and **open drain** (pull low, pull-up does the rest). Two headline facts:

- **Voltages:** typical use cases are **1.2 V, 1.8 V and 3.3 V** (or less). 5 V
  isn't characterised, but could work with enough drive, shorter lines and/or
  reduced speed.
- **Capacitance:** for full speed the bus load is limited to **50 pF per line**,
  far less than I2C. Higher capacitance works only at lower speed and with fewer
  features (e.g. no I2C devices).

Optional feature **F010** (B21, §6.11) adds an alternative electrical profile: a
**1.0 V** nominal supply and **100 pF** load, for uses like DDR5 Serial Presence
Detect.

#### 4.3.11.1.1 Typical I3C Basic use cases

The parameters common to push-pull and open-drain modes, condensed:

| Parameter | Value |
|---|---|
| VDD | 1.10–1.30 V (1.2 V nominal), 1.65–1.95 V (1.8 V), 2.97–3.63 V (3.3 V) |
| VIL / VIH | ≤ 0.3·VDD / ≥ 0.7·VDD (with −0.1·VDD and 1.1·VDD allowed for undershoot/overshoot) |
| Schmitt hysteresis | ≥ 0.1·VDD |
| VOL | ≤ 0.18 V at 2 mA (VDD < 1.4 V); ≤ 0.27 V at 3 mA (VDD ≥ 1.4 V) |
| VOH (push-pull only) | ≥ VDD − 0.18 V at 2 mA; ≥ VDD − 0.27 V at 3 mA |
| Input current per pin | ±10 µA (≥ 1.8 V nominal); ±5 µA (< 1.8 V) |
| Pin capacitance | ≤ 5 pF (< 1.8 V nominal); ≤ 10 pF (≥ 1.8 V) |
| SDA vs SCL pin capacitance mismatch | ≤ 1.5 pF (pins ≤ 5 pF); ≤ 3 pF (pins > 5 pF) |

Points the table doesn't make obvious:

- **Drive must be rated at about twice the listed current.** A device must sink the
  listed current *continuously* at VOL; pad drive ratings are normally peak currents
  at full voltage difference, so size the pad for roughly 2x.
- **The open-drain pull-up is switched off during push-pull operation.** It can be
  internal, a current source, or an external resistor driven from a pin.
  **Open drain never happens on SCL.**
- The **weak pull-up / high-keeper** is sized separately, needed for controller
  handoff and for HDR-BT's "park high" states.

**Sizing the open-drain pull-up.** Two limits:

- *Maximum* Rp, from the rise time: SDA must go from 0.3·VDD to 0.7·VDD in time.
  For an RC rise, that takes 0.8473·R·C, so **Rp ≤ tr / (0.8473 · Cb)**. Example:
  tr = 120 ns and Cb = 50 pF gives Rp ≤ about 2.8 kΩ.
- *Minimum* Rp, from the drivers: the weakest target must still pull SDA below
  VOL, so **Rp ≥ (VDD − VOL) / IOL**. Example: 1.8 V, 0.27 V at 3 mA gives
  Rp ≥ about 510 Ω.

Unless every target is known to have strong enough drive, size Rp between those
two limits.

> **Design note: pin capacitance mismatch.** The mismatch limit exists because
> SDA and SCL must see nearly the same RC. Otherwise their edges arrive at
> different times, which eats directly into the 3 ns tSU_PP and the hold budget.
> It's a pad-ring layout requirement, not just a datasheet line.

#### 4.3.11.1.2 Interoperability with legacy I2C targets

The 50 ns spike filter on I2C devices decides the bus speed. If **every** I2C
device has one, the bus can run at full I3C speed (with the mixed-bus high-time
limit). If **any** lacks it, the slowest unfiltered device sets the speed. An I3C
target that can also work as an I2C device may keep its filter on by default until
it learns it's on an I3C bus (B3, 4.3.2.1.1).

| I2C feature | On an I3C Basic bus |
|---|---|
| Fm speed | required |
| Fm+ speed | desirable |
| HS, UFm | not used (allowed, but the controller won't use it) |
| Static I2C address | required |
| 50 ns spike filter | desirable: without it, bus performance drops sharply and some features are lost |
| Clock stretching | **not allowed** |
| 10-bit addressing | not used |
| I3C reserved addresses | **not allowed** as static address |

### 4.3.11.2 Timing specification

**The idea:** minimise the time low-power devices spend awake by keeping bus
capacitance low and the clock fast in SDR, and use HDR (data on both edges) for
bulk transfers.

**Legacy I2C timing** (when talking to I2C devices) is the familiar Fm/Fm+ set:
fSCL ≤ 0.4 / 1 MHz; tSU_STA, tHD_STA, tHIGH, tSU_STO ≥ 600 / 260 ns; tLOW ≥ 1300 /
500 ns; tSU_DAT ≥ 100 / 50 ns; tBUF ≥ 1.3 / 0.5 µs; spike filter suppresses
pulses up to 50 ns. The SDA pin must be able to switch between push-pull and
open drain dynamically.

**Open-drain timing:**

| Parameter | Value | Why / note |
|---|---|---|
| tLOW_OD (SCL low) | ≥ 200 ns | time for the pull-up to raise SDA in a typical system; may be shorter if the controller knows SDA is already above VIH |
| tDIG_OD_L | ≥ tLOW_OD min + tfDA_OD min | as seen at the receiver |
| tHIGH_INIT | ≥ 200 ns | **first broadcast address only**: long enough for spike-filtered targets to see it and switch their filter off |
| tHIGH, mixed bus | ≤ 41 ns (tDIG_H ≤ tHIGH + tCF) | keeps I2C filters blind; may be exceeded when I2C devices may see the traffic, or for very short buses |
| tHIGH, pure bus | ≥ 24 ns (tDIG_H ≥ 32 ns) | same as push-pull |
| tfDA_OD | ≤ 12 ns | SDA fall time |
| tSU_OD | ≥ 3 ns | SDA set-up in open drain |
| tCAS (clock after START) | ≥ 38.4 ns; max 1 µs / 100 µs / 2 ms / 50 ms for ENTAS0–3 | targets without ENTASx use the 50 ms value; on mixed buses I2C devices further constrain the minimum |
| tCBP (clock before STOP) | ≥ tCAS min / 2 | |
| tCRHPOverlap | ≥ tDIG_OD_L min | overlap at controller handoff; not needed with external keepers on both lines |
| tAVAL | ≥ 1 µs | on a mixed bus with Fm devices it is 300 ns shorter than Fm's tBUF |
| tIDLE | ≥ 200 µs | |
| tNEWCRLock | ≥ tAVAL min | at handoff, the new controller doesn't drive SDA low during this time |

**Push-pull timing (SDR, multi-lane, HDR-DDR, HDR-BT):**

| Parameter | Value | Note |
|---|---|---|
| fSCL | 0.01–12.9 MHz, typical 12.5 | 1 / (tDIG_L + tDIG_H). 12.5 MHz is the maximum *sustained* rate; up to 12.9 MHz may appear in short bursts from jitter or skew |
| tLOW / tDIG_L | ≥ 24 / 32 ns | |
| tHIGH / tDIG_H, pure bus | ≥ 24 / 32 ns | 32 ns allows an extreme 40/60 duty cycle at 12.5 MHz |
| tHIGH_MIXED / tDIG_H_MIXED | ≥ 24 ns / 32–45 ns | the 45 ns max keeps I2C devices blind |
| **tSCO** (target clock-to-data) | **≤ 20 ns** | from a 90 Ω / 4 mA driver into 50 pF; also applies to controllers, which may act as targets |
| tCR / tCF (SCL rise/fall) | ≤ 100e6 / fSCL ns, capped at 60 ns | |
| tHD_PP, controller | ≥ tCR + 3 ns and tCF + 3 ns | both edges count in DDR |
| tHD_PP, target | ≥ 0 | |
| tSU_PP | ≥ 3 ns | |
| tCASr / tCBSr | ≥ tCAS min / 2 | around a Repeated START |
| Cb per line | ≤ 50 pF | |
| HDR-BT fSCL | 0.1–12.9 MHz, typical 12.5 | |
| tBT_HO | ≤ 10 µs | HDR-BT controller→target handoff delay |
| tBT_DBD | ≤ 1024 bytes | max HDR-BT delay bytes per opportunity (the "data block delay" mechanism, formerly tBT_STALL) |

The spec stresses that not every corner (max frequency, worst duty cycle, slowest
edges, longest tSCO) will happen at once. But your read budget must still close
with the corners that *can* coincide.

**What tSCO covers.** It is the target's **internal** delay from SCL at its input to
SDA starting to drive: the input pad, internal logic, and gate drive of the SDA
output (t4 + t5 in the spec's decomposition). The controller's own clock-to-pad
delay, wire delays in both directions and the controller's input pad are budgeted
separately at system level. A target with **tSCO > 20 ns** must set BCR[0], report
tSCO class **7 ("private agreement")** in GETMXDS maxRd[5:3], and tell the
controller the real value by private agreement.

**Read budget, worked through.** At 12.5 MHz with a 40/60 duty cycle the low
phase can be 32 ns. In that time: controller SCL output delay + SCL wire delay +
target tSCO + SDA wire delay + controller input pad + tSU_PP (3 ns) must all fit.
With tSCO = 20 ns, that leaves only about 9 ns for both pads and both wires. A
long bus therefore has to lower the frequency or stretch the low time. That's why
GETMXDS and maxRdTurn exist.

> **RTL note.** In the reference system the target is oversampled at about
> 200 MHz: synchroniser + filter + logic give roughly 25–30 ns from SCL fall to SDA
> out, above the 20 ns limit. Because the controller samples handoff bits *before*
> the SCL rise (B3), the reads fail when SCL low drops to 30 ns:
> `test_read_sampling_margin` shows the boundary. A silicon target meets 20 ns by
> clocking its output stage directly from SCL.

**Maximum read turnaround** (GETMXDS format 2) is different from tSCO: it's how long
after the write (index) the target needs before read data is ready, caused by clock
start-up, bridging or a slow inner processor. NACKs before that time are normal and
need no recovery; NACKs after it must be handled as errors (B10 escalation).

**Waveform conventions in the spec's timing diagrams:**

- START: SDA falls (open drain) while SCL is high; tCAS later SCL falls.
- Address ACK to write data: the ACK bit is open drain, the next data bits
  push-pull, with the overlap described in B3.
- NACK: the controller drives push-pull high to prepare an Sr, or low to prepare a
  STOP.
- Read T-bit: T = 0 then STOP or Sr; T = 1 to continue; T = 1 then the controller
  ends with **Sr immediately followed by STOP**. That's illegal for I2C devices
  (most don't mind) but legal for I3C.
- Controller handoff: the old controller's SDA/SCL drive and pull-up overlap with
  the new controller's (tCRHPOverlap, tNEWCRLock).

**Drive and timing per phase of a frame:**

| Frame start | START | A6 | A5–A0 + RnW | ACK | data + T | STOP |
|---|---|---|---|---|---|---|
| No contention on A6 (optimisation, B3) | open drain | open drain | **may be push-pull** | open drain | push-pull | push-pull |
| Contention on A6 | open drain | open drain | open drain (arbitration continues) | open drain | push-pull | push-pull |
| After Sr | – | push-pull (whole header) | push-pull | open drain | push-pull | push-pull |

Any number of Repeated STARTs may come before the STOP.

## Check yourself

1. A 3.3 V bus has 45 pF. What range of pull-up values meets both the rise-time
   and the VOL limit (use tr = 120 ns, VOL = 0.27 V at 3 mA)?
2. Why is controller hold time tied to tCR/tCF + 3 ns, while target hold time
   can be 0?
3. Your target's tSCO is 18 ns on silicon, but the board adds 6 ns each way.
   What does it report in GETMXDS, and what does the controller do with that?
