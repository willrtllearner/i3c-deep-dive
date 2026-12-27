# B19 · Timing control (F005)

I3C Basic v1.2 §6.6. How a target reports **when** an event really happened, even though
its IBI may reach the controller much later. Basic includes only **Async Mode 0**. This
chapter covers the model, the IBI payload format, the maths (with a worked example),
SETXTIME and GETXTIME.

## 6.6 F005: Timing Control

| Field | Value |
|---|---|
| Feature ID | F005 (the status table misprints it as "F002") |
| Version | 1, last updated in I3C v1.2 |
| Incompatible with | none |
| In I3C Basic | **partly**: Async Mode 0 only |

### 6.6.1 Scope and purpose (informative)

Implementing F005 means all *shall*s of §6.6.3, any *may*s, and (recommended) the
*should*s.

### 6.6.2 Technical overview (informative)

Timing control lets the system **cancel out** the uncertainties in when timing
information is sent or received: bus traffic, a busy controller or target, operation
latency, jitter. It offers:

- flexible implementation with significant capability enhancements;
- a way to **synchronise targets' time references (and so their events) to the
  controller's clock**, which can save energy at system level;
- timing information with **minimal target complexity**;
- **selectable accuracy** to suit the use case.

There are two families:

| Family | In Basic? | Idea |
|---|---|---|
| **Synchronous** | **no** | the controller sends periodic SYNC ticks, so all sensors sample at nearly the same moment |
| **Asynchronous** | **Mode 0 only** | each target **timestamps** its own events; the controller converts the timestamps to its own timebase |

The families can be used independently and **concurrently** on one bus. The one
restriction: **a target can have only one async mode enabled at a time**.

- Selecting an async mode the target **doesn't support** → it **stays** in its current
  mode.
- Selecting one it **does** support → it disables the old mode and switches.

#### 6.6.2.1 General principles

Timing exchange is an agreement made of three things:

1. **Two CCCs:**
   - **SETXTIME** (6.6.3.3): identifies bus events/markers (specific SDA/SCL edges),
     carries timing or control information (e.g. "abort"), and selects the procedure;
   - **GETXTIME** (6.6.3.4): queries support, current state, oscillator frequency and
     inaccuracy.
2. **One mode-specific marker** sent by the controller, which the targets synchronise to.
3. **One data-collection event** from the target, carrying the timing data the controller
   asked for.

### 6.6.3 Technical specification

#### 6.6.3.1 Synchronous systems and events

**Not in Basic.** The idea, for context: sensors sampling at "the same" rate still drift
apart because of oscillator differences. In sync mode the controller periodically sends a
**SYNC Tick**, and every target lines its sampling up to it. Then the controller can read
all the sensors in **one wake-up window** instead of waking for each.

#### 6.6.3.2 Asynchronous systems and events

The **event** need not be periodic, and the controller and target clocks can differ in
source, frequency and accuracy. The target timestamps the event, then raises an **IBI**.
The IBI may be delayed (busy bus, lost arbitration, controller not accepting yet). The
mechanism lets the controller convert the target's count into its **own** time scale,
correcting resolution and accuracy.

**Two target counts:**

| Count | Measured from → to | Width |
|---|---|---|
| **T_C1** | event → **EOT_C1** (Mode 0: the IBI acknowledgement) | **16 bits** |
| **T_C2** | **EOT_C1 → EOT_C2** (Mode 0: the T-bit of the IBI's mandatory byte) = the **calibration window** | **8 bits** |

The controller keeps its own reference counter (any unit, e.g. an RTC or a free-running
32-bit timer). It captures **C_REF at EOT_C1** and **C_C2** = its own count across the
same calibration window. Since the window is one shared, well-defined stretch of bus time,
T_C2 vs C_C2 tells the controller **the real ratio between the two clocks**. That ratio
converts T_C1 into controller ticks, and subtracting from C_REF gives the event time.

The controller knows the target's **nominal** frequency from GETXTIME. Comparing T_C2
with what it expected, given its own C_C2, gives an **error delta** that improves the
scale factor. **The faster the target clock is relative to the effective SCL rate, the
better the delta.** The controller can **lengthen** the window (e.g. by stretching
between EOT_C1 and EOT_C2) for more accuracy.

**Payload encoding rules:**

- **T_C1: 2 bytes, LSB first, then MSB. T_C2: 1 byte.**
- **Overflow** (e.g. a long transaction on a busy bus): report all ones, **0xFFFF** for
  T_C1 and **0xFF** for T_C2.
- A target whose clock is too inaccurate to make calibration useful may **skip T_C2** and
  send **0x00**. The controller then **shall** scale using only the GETXTIME frequency.
  Targets with stable, fast clocks help accuracy by reporting T_C2.

**Rules common to every async mode:**

1. A **mandatory byte (MDB)** follows the IBI ACK, so **BCR[2] = 1**.
   - **MDB[7:5] = `100`** = "timestamp follows" (the *timing information* group of the MDB
     table, B7/B14).
   - **MDB[4:0]** = event detail, by private contract.
2. Two events identifiable by both sides:
   - **EOT_C1**: latches T_C1 and opens the calibration window (mode-dependent: IBI ACK,
     an SCL edge, or some other bus event);
   - **EOT_C2**: closes the window (mode-dependent: the MDB's T-bit, an SCL edge…).
3. Other modes add **aBE** ("additional bus events"); not in Basic.
4. After the MDB: **T_C1 (16 bits)**, **T_C2 (8 bits)**, and optionally **aBE_TICKs (1
   byte)** = the number of aBEs seen between event and IBI ACK. aBE_TICKs isn't used in
   Mode 0.

Both values are in **target** clock ticks. The controller converts them using the
GETXTIME frequency (and T_C2). Where aBEs are used, the controller takes the timestamp of
the indicated aBE and subtracts T_C1.

The full spec defines more modes and more timing-control types, selected through the same
SETXTIME CCC. **Basic devices shall not support or enable them.**

**Async modes overview:**

| | Mode 0 (Basic) |
|---|---|
| Section | 6.6.3.2.1 |
| Character | simple for both sides; **replaces I²C out-of-band interrupt lines with timestamped IBIs** |
| Support | **mandatory for controllers** that do timing control; optional for targets |
| Enter with | SETXTIME sub-command **0xDF** |
| Target timer clock | target's local clock |
| Sample point | T0 (the event) |
| EOT_C1 | IBI ACK bit |
| EOT_C2 | T-bit after the MDB |

##### 6.6.3.2.1 Async Mode 0: Asynchronous Basic Mode

Every controller that does async timing control **shall** support Mode 0. It assumes the
target has a **reasonably accurate, stable clock** for its counter. **Both reference edges
happen after both sides agree the IBI is valid** (after the ACK).

Enter with **SETXTIME, sub-command 0xDF**.

- **EOT_C1 = the first SCL rising edge after the IBI's ACK**;
- **EOT_C2 = the first SCL rising edge after the MDB's T-bit**;
- aBE: not used.

The target's counter clock must stay stable enough over the whole event → IBI → payload
interval to count linearly.

**Sequence** (Fig. 150):

1. **Event (sample taken):** the target **starts its counter** and requests an IBI.
2. **IBI accepted:**
   - at EOT_C1: the target latches **T_C1**; the controller latches **C_REF** and starts
     C_C2;
   - at EOT_C2: the target latches **T_C2**; the controller latches **C_C2**;
   - the target sends `MDB · T_C1 LSB · T_C1 MSB · T_C2` (each byte with its T-bit).
3. **IBI not accepted** (NACK, lost arbitration): the target **keeps counting T_C1** and
   tries again; on eventual acceptance it carries on from step 2.
4. **Controller calculation:**

   **C_TS = C_REF − C_C2 × (T_C1 / T_C2)**

   - **T_C1 = 0** → no time is assigned to the event;
   - **T_C2 = 0** → scale with the GETXTIME frequency instead: C_TS = C_REF −
     T_C1 × (f_ctrl / f_target).

**Worked example (my numbers).** The target clock is nominally 10 MHz (GETXTIME
frequency byte = 20) but really runs at 10.2 MHz. The controller timer ticks at 100 MHz
(10 ns). The bus runs at 12.5 MHz, so the 9-bit window (MDB + T-bit) is 0.72 µs. The
real event → ACK latency is 3.100 ms.

- **T_C1** = 3.1 ms × 10.2 MHz = **31 620**.
- **Nominal scaling only** (as if T_C2 = 0): 31 620 / 10 MHz = 3.162 ms → **62 µs error**
  (the 2 % oscillator error).
- **Unstretched window:** T_C2 = 0.72 µs × 10.2 MHz ≈ **7** (truncated), C_C2 = **72**.
  C_REF − 72 × 31 620 / 7 → 3.252 ms → **152 µs error**: *worse* than nominal, because
  T_C2 = 7 has ±14 % quantisation.
- **Window stretched to 24 µs** by stalling SCL during the MDB: T_C2 = **244**, C_C2 =
  **2 400** → 31 620 × 2 400 / 244 → 3.110 ms → **10 µs error** (0.3 %, limited by T_C2's
  ±1 count in 244).
- Don't stretch too far: **T_C2 is 8 bits.** Past 255 counts (25 µs here) it saturates
  at 0xFF and the calibration is lost.

That's the spec's point: **the 9-bit window only calibrates well if the target clock is
fast compared with SCL.** Otherwise stall SCL during the MDB (costing bus time), keeping
T_C2 below 255, or rely on nominal scaling plus GETXTIME's inaccuracy bound, or use a
more advanced mode.

> **RTL note (target side).** You need: a free-running counter started on the event
> (saturating at 0xFFFF), a capture on the **first SCL rise after the IBI ACK**, a
> second counter that starts there and captures on the **first SCL rise after the MDB's
> T-bit** (saturating at 0xFF), and an IBI payload mux that sends MDB = {3'b100, info},
> T_C1[7:0], T_C1[15:8], T_C2. The capture points are edges your SDR engine already
> knows about, so expose them as one-cycle strobes. SETXTIME 0xDF resets both counters.
> If the IBI is lost, **don't restart** the T_C1 counter.

##### 6.6.3.2.2 Async Mode 1: Asynchronous Advanced Mode

Not in Basic.

##### 6.6.3.2.3 Async Mode 2: Async High-Precision Low-Power Mode

Not in Basic.

##### 6.6.3.2.4 Async Mode 3: Async High-Precision Triggerable Mode

Not in Basic.

#### 6.6.3.3 Set Exchange Timing Information (SETXTIME)

| CCC | Broadcast | Direct | Support |
|---|---|---|---|
| SETXTIME | **0x28** | **0x98** | conditional (if timing control is supported) |

- **Broadcast:** `S 7E/W ACK · 0x28 · Sub-command [· data] · P/Sr`.
- **Direct:** `S 7E/W ACK · 0x98 · Sr · addr/W ACK · Sub-command [· data]`, repeatable
  for more targets.
- The first byte is a **sub-command** that selects the function; some sub-commands carry
  data. It used to be called the "defining byte" (before v1.1); only the name changed, to
  keep "defining byte" for direct-CCC usage.

| Sub-command | Function | Data | Basic? |
|---|---|---|---|
| 0x7F | Sync Tick | none | no |
| 0xBF | Delay Time | 1 byte | no |
| **0xDF** | **Enter Async Mode 0**: all targets and controllers use Basic Async mode (anchors: IBI ACK, and the T-bit after the first IBI payload byte). **All devices reset their internal counts.** Controllers supporting timing control must support it. | none | **yes** |
| 0xEF | Enter Async Mode 1 | none | no |
| 0xF7 | Enter Async Mode 2 | none | no |
| 0xFB | Enter Async Mode 3 | none | no |
| 0xFD | Async Trigger (Mode 3) | none | no |
| 0x3F | TPH | ≥1 byte | no |
| 0x9F | TU | 1 byte | no |
| 0x8F | ODR | 1 byte | no |
| **0xFF** | **Exit**: all targets leave the enabled timing modes / timing control off | none | **yes** |
| others | reserved | – | – |

A Basic target should still **parse** the non-Basic sub-commands far enough to keep the
framing right (consume their data bytes) and **stay in its current mode** (the
unsupported-mode rule).

#### 6.6.3.4 Get Exchange Timing Support Information (GETXTIME)

Direct only, **0x99**. **Required** if a target supports any timing-control mode. Frame:
`S 7E/W ACK · 0x99 · Sr · addr/R ACK · Modes · State · Frequency · Inaccuracy · P`,
repeatable.

**Supported Modes byte** (1 = supported):

| Bit | Meaning |
|---|---|
| 0 | Sync mode (not in Basic) |
| 1 | **Async Mode 0** |
| 2 | Async Mode 1 (not in Basic) |
| 3 | Async Mode 2 (not in Basic) |
| 4 | Async Mode 3 (not in Basic) |
| 7:5 | reserved |

**State byte:**

| Bit | Meaning |
|---|---|
| 0 | Sync mode enabled (not in Basic) |
| 1 | **Async Mode 0 enabled** |
| 2–4 | Async Modes 1–3 enabled (not in Basic) |
| 6:5 | reserved |
| 7 | **Overflow**: a counter overflowed since the last check |

**Frequency byte:** the target oscillator in **0.5 MHz steps** up to 127.5 MHz. The
special value **0 = about 32 kHz**. Example: 20 → 10.0 MHz.

**Inaccuracy byte:** maximum variation in **0.1 % steps**, up to 25.5 %. Example: 25 →
±2.5 %.

> **Using inaccuracy.** The inaccuracy byte tells the controller how bad nominal-only
> scaling can be: T_C1 × inaccuracy. With 25 (2.5 %) and a 3 ms latency, that's ±75 µs.
> If that's too much for your sensor fusion, you need the T_C2 calibration (and maybe a
> longer window).

## Check yourself

1. Why must the target **not** restart its T_C1 counter when its IBI loses arbitration?
2. Why do both EOT points come *after* the IBI ACK, rather than at the START?
3. A target has only a 32 kHz clock. What T_C2 will it usually report in Mode 0, and how
   will the controller scale its T_C1?
4. What happens if the controller sends SETXTIME 0xEF (Mode 1) to a Basic target
   that is in Mode 0?
