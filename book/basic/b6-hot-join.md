# B6 · Hot-Join

I3C Basic v1.2 §4.3.5. How a device that appears on a running bus asks for an
address, without ever confusing a bus that is mid-transfer or in HDR mode.

## 4.3.5 Hot-Join mechanism

Hot-Join lets a target join **after** the bus has been configured (never
before). Two use cases:

- **Same board, powered later.** A device that is unpowered until needed. While
  unpowered or powering up it must stay within the target electrical limits
  (including capacitance), see 4.3.5.1.
- **Plugged in later** (module, connector). How insertion is done is out of
  scope, but it must not disturb SCL/SDA or break electrical limits.

Any device that can act as a target may Hot-Join, including a secondary
controller. After a Hot-Join the Active Controller must send **DEFTGTS** so
secondary controllers learn about it, and it must also tell the bus promptly
when it finds that a previously joined target has gone (no response, or some
out-of-band mechanism).

### The flow

1. **Request.** When eligible (below), the joining target sends an IBI-style
   request with the reserved address **7'h02 and W**: the Hot-Join request. It
   has **no MDB, no payload**. It asks for a DAA run with ENTDAA.
2. **Controller answer.**
   - **NACK**: rejected for now. The target keeps trying, using the normal IBI
     request rules.
   - **ACK**: accepted. The target waits for ENTDAA and **never sends another
     Hot-Join request** after seeing an ACK.
   - After either answer the controller may broadcast **DISEC with DISHJ** to
     stop Hot-Joins (typical after a NACK). If another device joins before the
     controller is ready, it may have to do this again.
   - Later it may broadcast **ENEC with ENHJ**. Targets that had been disabled
     may then re-send their request.
3. **DAA.** Eventually the controller broadcasts **ENTDAA**. Only eligible
   targets without an address take part, so the newcomer gets one.
   - A reduced-functionality secondary controller may decline Hot-Joins (NACK +
     DISEC) and later hand the controller role to a more capable controller.
   - A Hot-Join-capable target is eligible for ENTDAA **if and only if it has
     sent a Hot-Join request**.
   - The ACK does not promise *immediate* DAA; ENTDAA can come much later.
   - **Hot-Join only works with ENTDAA.** Targets without ENTDAA must not use
     Hot-Join.
   - A Hot-Join target that must get the *same* address every time should use a
     fixed PID (B5).

Annex E has the informative flow diagram for standard and passive Hot-Join.

**Detecting departures.** A controller isn't told when a target disappears. It
finds out by repeatedly addressing it with a CCC every target must always
answer, such as **GETSTATUS**. If the target is gone, the controller either
recycles its address or reserves it for a possible re-join.

**Three corner cases from the spec:**

- **The first 7E header turns into a Hot-Join.** The controller's very first,
  slow `7E/W` (the one that lets targets switch off spike filters) may be won
  by a Hot-Join request. The controller ACKs it, sends STOP, and re-sends the
  slow 7E header.
- **Power-up race.** A Hot-Join target powered together with the Primary
  Controller may pull SDA low before the bus has even started (lines pulled up,
  bus idle). A Primary Controller that needs **1 ms or more** to start must
  either tolerate SDA being held low when it's ready, or hold SDA and/or SCL low
  until ready so the target never sees Bus Idle.
- **Soldered-down Hot-Join parts.** A device that *can* Hot-Join should offer a
  pin strap or NVM bit to turn Hot-Join off when it's just a normal device on
  the board.

### Target Hot-Join requirements

The joining target should be **single-minded**: it does nothing but try to send
its request until it is ACKed, or until it is disabled with DISEC.

1. **Eligibility on first connection.**
   - *Standard method:* wait at least **tIDLE** (Bus Idle, 200 µs) with SDA and
     SCL both high.
   - *Passive method:* the conditions in 4.3.5.3.
   - Several devices may become eligible together and request together.
2. **Sending.** After a START, drive **7'h02 / W** in the arbitrable header. The
   START may be someone else's, or (standard method only) its own: pull SDA low
   and wait for the controller to drive SCL low. A passive target without a
   timer must wait for another device's START.
   If several targets win together with the same request, they don't each need
   a separate request: if the controller answers, all of them take part in the
   next ENTDAA.
3. **Keep trying** on each later START until ACKed. Stop after the first ACK.
4. **After the first ACK or NACK**, behave as a target without a dynamic address
   (B3, 4.3.2.1): process required broadcast CCCs; optionally re-send after a
   broadcast ENEC(ENHJ) that follows a DISEC(DISHJ) (this doesn't change ENTDAA
   readiness); and stay ready for ENTDAA, which may come right after the ACK/NACK
   + Sr, after a STOP and some delay, or after an Sr followed by other traffic.
   A *standard* Hot-Join target must not act on bus traffic as a normal target
   **until** it has sent its first request and seen ACK/NACK, because waiting
   for Bus Idle is how it knows the bus isn't mid-transfer or in HDR.

Once it has emitted a request, the target stays ready for ENTDAA, even after a
NACK, or a NACK followed by DISEC(DISHJ). Before emitting one, it is **not**
eligible for ENTDAA.

The request always follows a START, so it is arbitrated. 7'h02 is so low that
it almost always wins.

> **RTL note.** The reference target implements the standard method only:
> `hj_allowed` requires no dynamic address and ENHJ; `req_go` waits for
> `bus_idle`. Lab 07 asks you to write this logic. Passive Hot-Join would add a
> "seen a 7E/W frame ending in STOP" flag and would join the next START.

### 4.3.5.1 Failsafe device pads

A Hot-Join device must have **failsafe** SCL/SDA pads (or external protection):
when unpowered but connected, they must not draw extra current from the bus,
whether the line is high or low. Leakage through ESD diodes to the rail and
clamps are the usual culprits. Special connectors or connection order can also
solve it. The difference between unpowered and powered leakage must stay within
the normal active-pad range Ii (Table 46).

> **Design note.** A non-failsafe pad on an unpowered device back-powers it
> through the ESD diode from the bus pull-up, and drags the bus high level
> down. That shows up as random arbitration losses on *other* devices, which is
> very hard to debug in the lab.

### 4.3.5.2 Legacy I2C buses and Hot-Join

Hot-Join doesn't exist on I2C buses, and a target must not try it there. Two
ways to guarantee that: a pin/NVM option to disable Hot-Join, or the passive
method, which only joins once it has seen proof that the bus is I3C.

### 4.3.5.3 Passive Hot-Join

Same flow, different eligibility:

- First wait for an **SDR frame addressed to 7'h7E/W that ends with a STOP**. This
  proves the bus is I3C in SDR mode.
- Then wait for the **next START**, issued by the controller (after at least Bus
  Free) or by another target requesting a START (after at least Bus Available),
  and send 7'h02 / W in its arbitrable header.

A passive target doesn't need a Bus Idle timer. If it has one, it must still be
able to tell a START carrying 7E from an Sr.

On some buses waiting for a recognisable header can take a long time. Because a
passive target has already seen a full SDR frame, it should follow the normal
"no dynamic address yet" target rules (and process broadcast CCCs such as
ENEC/DISEC) even before it sends its request, **except ENTDAA**, which it may
only join after requesting.

A device supporting both methods may use either: opportunistically join a START
it recognises, or wait for Bus Idle and make its own START.

## Check yourself

1. Why does a standard Hot-Join target ignore CCCs until after its first request,
   while a passive one may process them earlier?
2. The controller ACKs a Hot-Join but runs ENTDAA ten seconds later. What must
   the target do meanwhile if it sees another START?
3. Two identical boards with fixed PIDs Hot-Join at the same instant. What
   happens in ENTDAA, and why can't the controller detect it this time?
