# B3 · Bus communication (SDR)

I3C Basic v1.2 §4.3.2. Everything an SDR frame is made of: how targets decide a
message is theirs, the arbitrable header, the rules that settle collisions, the
address map, the three ways the 9th bit differs from I2C, the exact SDA
handoffs, and how clock shaping hides I3C from I2C devices.

## 4.3.2 Bus communication

SDR is I2C with four deliberate changes:

1. **START / STOP look identical to I2C**, but have I3C timing (Table 49 vs the
   I2C table 48).
2. **STOP or Sr is tolerated anywhere SCL is high while the controller owns SDA
   (or SDA is open drain).** I2C only expects them after a NACKed address or an
   ACK/NACK of data. I3C *prefers* those places too (plus right after an ACKed
   7E), but does not forbid others. A STOP/Sr in the middle of an address or
   data byte **cancels** that address or byte. That's the hook error recovery
   uses (B10).
3. **The address header is bit-identical to I2C** (7 bits + RnW + ACK) but may be
   faster.
4. **Data words are 9 bits like I2C, but the 9th bit is not an ACK** (§4.3.2.3).
   And SCL is driven only by the controller, normally push-pull (open drain is
   allowed).

Because the bit counts match I2C, a target only has to know whether a message
is I3C when it is addressed to it.

**When is a message SDR I3C?** A *message* runs from START/Sr to the next
Sr/STOP. It is an I3C SDR message if its address is:

- **7'h7E**, the broadcast address. Every I3C target matches it; no I2C device
  can, because 7E is reserved in I2C.
- the target's own **dynamic address** (a target *may* choose to NACK its own
  address, for example when busy).

Any other address: the I3C target ignores the message, must not transmit, and
waits for the next Sr or STOP. Legacy I2C targets behave the same way for
addresses that aren't theirs, and many never even see I3C messages (§4.3.2.4).

### 4.3.2.1 Role of the I3C Basic target

A "target" is a role. It can be a standalone device or one of several Virtual
Targets in a composite device; each gets its own dynamic address.

**A target doesn't need to know what kind of bus it is on.** With an I2C static
address it may act as an I2C device *until it gets a dynamic address*; after
that it acts only as an I3C target (unless reset). But even while acting as an
I2C device on an I3C bus, it **must ACK `START + 7E/W`** (the only exception is
a device deliberately staying I2C-only, which keeps its spike filter on).

**Before it has a dynamic address** a target that recognises 7E must:

- process the required broadcast CCCs: ENTDAA, RSTDAA (no effect), ENEC, DISEC.
  ENTDAA support is optional only for devices meant for buses that use SETAASA /
  SETDASA. A target that never makes Controller Role Requests may ignore the CR
  bit in DISEC;
- recognise **ENTHDR0–7** and then wait for the HDR Exit Pattern;
- optionally process SETDASA (if its static address matches) and SETAASA;
- **ignore all direct CCCs**, but still find their end (Sr + 7E, or STOP);
- support or ignore other broadcast CCCs as it likes (it may, for example,
  accept test mode only while it has no address);
- ignore address-related TE0 errors (it has no address to be wrong about).

**Header matching rules, in order:**

1. After START or Sr, at any legal speed, compare the address with 7E, with its
   dynamic address (once assigned) and with any group addresses it holds.
2. Own dynamic address: ACK and process as SDR, or **passively NACK** (don't
   drive) and ignore everything until the next Sr/STOP.
3. Own group address with RnW = 0: ACK and treat it like a write to its dynamic
   address, or passively NACK. (Group reads are not allowed, B5.)
4. **7E with RnW = 0**: process the message at least through the first data
   byte. That byte is a **CCC**. Process every *required* CCC (always or
   conditionally required, see the CCC table in B9). Some direct CCCs, notably
   **GETSTATUS**, must be answerable *even while the target is busy* and can't
   accept anything else. If the CCC changes the bus mode:
   - DAA mode: take part if you have no dynamic address, otherwise wait for STOP;
   - HDR mode: enter it if supported, otherwise enable the HDR Exit detector.
5. Not addressed: wait for Sr or STOP. Monitoring the bits is allowed, but
   that's all.

> **RTL note.** Rule 4's "GETSTATUS even when busy" means your target's CCC path
> must not stall behind an application FIFO. Design the CCC responder as its own
> small machine with its own data source (the reference does this with
> `i3c_tgt_ccc`'s combinational GET mux).

#### 4.3.2.1.1 Role of an I3C Basic target acting as an I2C target with a static address

Two situations: on a pure I2C bus (I2C controller), or on an I3C bus where the
controller never gives it a dynamic address. Then it speaks I2C on its static
address.

**The spike-filter handshake.** Such a target may keep a ≥50 ns I2C spike filter
while it is an I2C device, but must **disable it after ACKing the first I3C
header** (`START + 7E/W`). For that to work, the controller must send at least
that first 7E header with I2C-visible timing: the high period is the special
**tHIGH_INIT ≥ 200 ns** (Table 49). Otherwise a filtered target would never see
it.

It is safe for an I3C target to run with its filter off on an I3C bus because of
two hard requirements: it recognises all required broadcast CCCs (including
ENTHDRx) before having an address, and it recognises the HDR Exit Pattern. So it
can see the short I3C SCL pulses without misreading them, which a plain I2C
device can't.

#### 4.3.2.1.2 Composite devices and Virtual Targets

A composite device presents several Virtual Targets through shared peripheral
logic. It keeps a separate configuration (including the dynamic address) per
Virtual Target. The shared logic:

- runs ENTDAA for all of them (supplying each one's PID during arbitration) and
  raises Hot-Join requests when needed;
- if SETDASA/SETAASA are used instead, needs a **unique static address per
  Virtual Target**;
- handles SDR framing, HDR framing and CCC flows, routes private writes to the
  right function and collects private-read data and IBI requests from them;
- handles RSTACT + Target Reset Pattern and turns them into internal resets.

Such a device should set BCR[4] and report details with GETCAPS(VTCAPS). Beware
side effects: a CCC to one Virtual Target can affect the others, and some
capabilities reported by one Virtual Target apply to the whole device.

#### 4.3.2.1.3 Targets supporting group addresses

A target with group addresses has *one* set of capabilities and settings. GET
CCCs answered through any of its addresses describe the whole target (unless a
CCC says otherwise). It should ACK direct SET CCCs sent to any of its dynamic or
group addresses, unless the CCC format isn't allowed for groups or a CCC defines
group-specific behaviour (MLANE is the example).

### 4.3.2.2 I3C Basic address header

Same format as I2C: 7 address bits, RnW, ACK/NACK.

- **After START: arbitrable** (§4.3.2.2.1). START, at least the first address
  bit and the ACK are open drain. The rest *may* go push-pull with the
  optimisation in §4.3.2.2.2.
- **After Sr: always push-pull**, except the ACK/NACK bit (§4.3.2.2.4).

Through the arbitrable header a target can send three requests:

| Request | Header the target drives | Who may send it |
|---|---|---|
| In-Band Interrupt | own dynamic address + **R** | IBI-capable targets (B7) |
| Controller Role Request | own dynamic address + **W** | only devices whose BCR says controller-capable (secondary controllers, or a primary that gave the role away and wants it back) |
| Hot-Join | **7'h02** + W | a device that becomes available after the bus is running (B6) |

A target may make a request in exactly two bus conditions:

1. **The controller sends a START after Bus Free** (not an Sr). The target drives
   its header bits under the arbitration rules.
2. **The bus is in Bus Available** (B4). The target makes its own START by
   pulling SDA low, then:
   - the controller must pull **SCL low within tCAS**;
   - the controller **also pulls SDA low, overlapping the target**;
   - once SCL is low, the target drives SDA open drain only;
   - the target then sends its header as in case 1.

> **RTL note.** "The controller also pulls SDA low" is easy to miss. If the
> controller just starts clocking, then when the target releases (its address
> bit is 1) the line rises before the controller is driving anything. The
> reference controller issues a normal START primitive in this case
> (`TSTART` in `rtl/i3c_ctrl.sv`).

#### 4.3.2.2.1 I3C Basic address arbitration

Arbitration uses the plain open-drain rule, the same for controller and targets:

- **Bit = 0:** drive SDA low after the SCL falling edge, hold until the next
  falling edge. Others driving low too is fine.
- **Bit = 1:** release (high-Z) at the SCL falling edge, and **check SDA on the
  SCL rising edge**. If it is low, someone else is sending a smaller address:
  you have **lost**. Stop driving for the rest of this header and wait for a
  future START (not an Sr).

Lowest address wins. So **a dynamic address is also an IBI priority** (B7).
Since 7E is `1111110`, almost any target address beats the controller's 7E
header, which is what makes interrupts in-band.

#### 4.3.2.2.2 I3C Basic address arbitration optimisation

An open-drain header is slow (tLOW_OD ≥ 200 ns per bit). The optimisation
shortens it:

- **Address planning.** The controller gives IBI-capable targets and secondary
  controllers addresses in the **lower half (7'h03–7'h3F, so A6 = 0)**, and
  targets that can't request anything addresses in the **upper half
  (7'h40–7'h7B, A6 = 1)**. This isn't always possible: a target with a static
  address and no SETNEWDA support may force an upper-half address.
- **Header acceleration.** While sending a 1 (as in 7E), the controller samples
  SDA at the SCL rise. If it reads 1, no requester can be active (they all have
  A6 = 0), so it may send the **rest of the header up to the ACK in push-pull**.
  If it was sending a 0, or a target pulled SDA low, it stays open drain.
- **Pulse width.** When only I3C devices are involved, the controller may keep
  SCL high under 50 ns even in open drain. I2C devices then see a constant 0;
  only the low time has to be long (for the pull-up). With I2C devices in the
  transaction, full I2C timing is needed.
- **Never for the first 7E after bus initialisation**, unless the controller
  knows no target has a spike filter: that first header must be seen by
  filtered targets so they can turn their filters off.

> **Design note.** Address planning is a controller *firmware* decision with a
> *hardware* payoff. Expose "enable header acceleration" and a per-device
> "may request" bit, and let software allocate addresses accordingly.

#### 4.3.2.2.3 Consequence of the controller starting a frame with a target address

Normally the controller starts a frame with **7E** (any I3C message) or an I2C
static address (I2C-only traffic). Both may be arbitrated, so it must watch for
IBIs, Controller Role Requests and Hot-Joins, and ACK or NACK them.

If it starts with a **target's dynamic address**, that same target may be
requesting at the same time. Three outcomes:

| Controller sends | Target sends | Result | Rule |
|---|---|---|---|
| `A/W` (private write) | `A/R` (IBI) | Differ at RnW: controller wins | Target ACKs/NACKs the write and **defers its IBI** |
| `A/R` (private read) | `A/W` (CR request) | Differ at RnW: target wins | Controller ACKs/NACKs the CR and **defers its read** |
| `A/W` | `A/W` (CR) | Identical: nobody sees a loss, nobody ACKs | Target defers its CR |
| `A/R` | `A/R` (IBI) | Identical: nobody sees a loss, nobody ACKs | Target defers its IBI |

For the two identical cases the controller, seeing a NACK, **defers its
transfer and re-sends the target address after a Repeated START**, typically
right away. A header after Sr is not arbitrated, so the controller always wins.
This tells the controller whether the NACK came from the collision or from a
target that really refuses, and avoids a live-lock.

> **Case study.** The reference RTL's random regression found the `A/R` vs IBI
> collision before the RTL implemented this rule (an empty read). The first fix
> retried with a 7E header after a STOP. The spec's way, Sr plus the address, is
> cheaper and is what the RTL does now. Test:
> `test_ibi_collides_with_no7e_read`, which expects
> `S A/R NACK | Sr A/R ACK …` on the wire and the deferred IBI afterwards.

#### 4.3.2.2.4 Address header after a Repeated START is push-pull

After an Sr, **no target may send its address or 7'h02**. So the controller
drives the 7 address bits and RnW **push-pull** (unless the message is for an
I2C device). The ACK bit stays open drain so the target can ACK or passively
NACK.

#### 4.3.2.2.5 I3C Basic target address restrictions

The dynamic address map, compressed:

| Address(es) | Rule | Why |
|---|---|---|
| 7'h00 | never | reserved |
| 7'h01 | never as normal DA | reserved for SETDASA point-to-point mode |
| 7'h02 | never | Hot-Join address |
| 7'h03 | optional | marked reserved by I2C |
| 7'h04–7'h07 | only if no I2C High-Speed-mode devices are present | I2C HS master codes |
| 7'h08–7'h3D | free (54) | |
| 7'h3E, 5E, 6E, 76, 7A, 7C, 7F | never | one bit-flip from 7E, so a single-bit error would turn them into a broadcast (TE0) |
| 7'h3F–7'h5D, 5F–6D, 6F–75, 77 | free | |
| 7'h78–7'h79, 7'h7B | only if no I2C device uses 10-bit extended addressing | I2C 10-bit prefix |
| 7'h7D | only if no I2C device uses Device ID mode | I2C Device ID |
| 7'h7E | never | broadcast |

Linux reserves 0x00–0x07 outright, which is stricter than the spec. Stricter
is always legal; looser is not. The reference RTL's `addr_reserved()` follows
Linux.

### 4.3.2.3 I3C Basic SDR data words

Same 9-bit length as I2C, three differences:

1. **ACK → write handoff.** In I2C an overlapping ACK-low into the first data bit
   is harmless (open drain). In I3C the data is push-pull, so the handoff is
   *specified* (§4.3.2.3.1).
2. **9th bit of a write is parity**, not an ACK. The target must **never drive
   SDA during controller-written data**.
3. **9th bit of a read is end-of-data**: the target can end the read, the
   controller can abort it.

The 9th bit is called the **T-bit** ("transition") in both directions.

**Read watchdog.** A target *should* have an SDA-read detector: if SCL hasn't
changed for **150 µs** or more during a read, give up, release SDA and wait for
Sr or STOP. This prevents a target from holding SDA forever if the controller
crashed mid-read (compare the controller-side recovery in B10).

#### 4.3.2.3.1 Transition from address ACK to SDR controller write data

The ACK is open drain from the addressed target(s): all targets ACK 7E, or one
target ACKs its address (NACK if nobody is there). For a write, SDA must go
from open drain to push-pull for the first data bit:

1. The target holds SDA low through the ACK's SCL-low period (open-drain
   timing).
2. The target **releases SDA as soon as it sees SCL rise** (push-pull timing).
3. **After the SCL rise, the controller drives SDA low.** Both pull low for a
   moment, which is safe. SCL high may be as short as tDIG_H min.
4. At the **next SCL fall** the controller starts driving data push-pull.

After a NACK the controller may continue with an Sr or give up the bus with a
STOP.

> **Case study, and why this rule exists.** The first reference controller
> ignored this handoff: the target released at SCL *fall* and the controller
> started driving after a programmable hold time. The bus monitor then showed
> SDA contention whenever the hold was below about 20 ns, *while the data still
> read back correctly*. Implementing the rule above removed the dependence:
> `test_spec_handoff_removes_turnaround_hazard` now passes at every hold
> setting. The point of the spec handoff is that no margin is needed.

> **RTL note.** To drive low "after the SCL rise" the controller must already
> know an ACK arrived, so it samples the ACK **before** raising SCL (end of the
> low phase), then drives low in the same cycle it raises SCL. See `early` in
> `rtl/i3c_ctrl_biteng.sv`.

#### 4.3.2.3.2 Transition from address ACK to mandatory byte during IBI

The mirror case: the **controller** ACKs (open drain) an IBI from a target
whose BCR[2] = 1, and the **target** must take over SDA for the MDB:

1. The controller holds SDA low through the ACK's SCL-low period.
2. **After SCL rises, the target drives SDA low as soon as possible** (overlap).
3. The controller releases after (a) at least that target's tSCO, or (b) a safe
   fixed time, or (c) at the next SCL fall at the latest, which suits any
   target. SCL high may be tDIG_H min.
4. At the next SCL fall the target drives MDB bits push-pull.

For a NACKed IBI, the controller continues with an Sr or a STOP. The Sr option
is what lets it break an IBI live-lock (B7).

#### 4.3.2.3.3 Ninth bit of SDR controller-written data as parity

**T = XOR(D[7:0], 1)**: odd parity, so the 9 bits always hold an odd number of
1s. 0xFF → T = 1, 0x00 → T = 1, 0xFE or 0x01 → T = 0. Linux computes the same
value in its DAA parity helpers.

The T-bit must stay valid through the SCL high period. After the *last* byte,
the controller uses the following SCL low to set SDA up (or not) for the Sr or
STOP.

#### 4.3.2.3.4 Ninth bit of SDR target-returned (read) data as end-of-data

In I2C only the controller can end a read. In I3C the **target** decides how
many bytes it returns (up to its MRL, or its IBI payload size), and the
**controller** can still abort early:

**T = 0: end of data.**
- The target sets SDA low at the SCL fall and **releases on the next SCL rise**.
- The controller **drives SDA low on that rise** (overlap), then issues STOP or
  Sr (on the next clock or the one after, as in I2C).

**T = 1: more data, abort possible.**
- The target sets SDA high at the SCL fall and releases on the rise: the bus is
  **parked high** by the pull-up / high-keeper for SCL high.
- To continue, the controller does nothing.
- To abort, the controller drives SDA low *after* the rise. That's an Sr. It must
  wait long enough after the rise that the target has released, extending SCL
  high if necessary. Then it can send a new address or a STOP. On a mixed bus it
  should stretch the following SCL low so I2C spike filters reset.
- The target samples SDA at the next SCL fall: high = continue with the next
  byte; low = aborted, never drive again in this message.

> **RTL note.** This is the same trick as the ACK handoff: the controller must
> know T before raising SCL so it can overlap a T = 0 immediately. It therefore
> samples the T-bit at the end of the low phase, which makes the **SCL low time
> minus the controller's input delay** the target's tSCO budget. In the
> reference system that's why reads fail at 16.7 MHz: the oversampled target's
> tSCO (~25–30 ns) exceeds the spec's 20 ns (`test_read_sampling_margin`).

### 4.3.2.4 Use of clock speed to prevent legacy I2C devices from seeing I3C

Three bus configurations:

| Configuration | Who is on the bus | SDR I3C messages | HDR-DDR / HDR-BT |
|---|---|---|---|
| **Pure bus** | only I3C devices | any fSCL in the legal range | any fSCL |
| **Mixed fast bus** | I3C + I2C targets that have a *true* 50 ns spike filter, no clock stretching | SCL high kept within tDIG_H_MIXED (min–max); I2C messages at Fm/Fm+ | same high-time limit |
| **Mixed slow / limited bus** | I3C + I2C targets **without** a true spike filter | Fm / Fm+ only (faster only if all I2C devices are index 1) | not allowed |

(HDR-TSP/TSL are not part of I3C Basic.)

The trick on a mixed fast bus: a true I2C filter doesn't see an SCL high shorter
than 50 ns, across process and temperature, so the I2C device sees SCL as
permanently low and ignores all I3C traffic.

#### 4.3.2.4.1 Use of duty cycle to achieve lower effective speed in a mixed fast bus

On a pure bus you just change frequency. On a mixed fast bus the **high time
must never exceed tDIG_H_MIXED** (45 ns max at the receiver), so to run slower
the controller **stretches the low time** instead:

- 40 ns high + 280 ns low = 320 ns → 3.125 MHz;
- 40 ns high + 80 ns low = 120 ns → 8.3 MHz, keeping I2C filters tracking "low".

This is invisible to I2C devices, keeps their filters reset, is trivial for the
controller to generate, and costs I3C targets nothing (they only react to edges
and must handle 12.5 MHz anyway). It is also how a controller slows down for a
target that reported limits with GETMXDS.

What it does **not** fix: long, heavily loaded buses. A short high time may not
give SDA enough time to propagate, however long the low time is.

> **RTL note.** Generate SCL high and low from separate counters (the
> reference bit engine has `t_pp_high` / `t_pp_low`). A single divider with a
> 50% duty cycle can't do mixed-bus I3C at all below about 11 MHz.

## Check yourself

1. Write the exact order of SDA drivers, edge by edge, for: `7E/W ACK`, a CCC
   byte with T, `Sr`, `A/R ACK`, one data byte with T = 0, STOP. Mark every
   overlap.
2. Why is the `A/R` vs IBI collision resolved with an Sr instead of a STOP?
   What would a STOP risk?
3. With header acceleration enabled, a new secondary controller gets an
   upper-half address. What breaks, and how would you detect it in a
   testbench?
4. Your controller samples read data 2 clocks after the SCL rise because of its
   synchroniser. Can it still implement the T = 0 overlap? What has to change?
