# B12 · HDR pattern tolerance

I3C Basic v1.2 §4.3.10. The minimum every device must understand about HDR,
even one that supports no HDR mode at all, so that HDR-capable and SDR-only
devices can share one bus.

## 4.3.10 HDR pattern tolerance

HDR modes are optional, but every I3C Basic target must recognise two events:

- **the controller entering an HDR mode**: any ENTHDRx CCC;
- **the controller sending the HDR Exit Pattern**: the way back to SDR.

That's what makes it safe for an SDR-only target to sit on a bus that uses HDR.

### 4.3.10.1 HDR entry

- Each HDR mode is separate. Targets and controllers may support any combination,
  including none (controllers are encouraged to support all). HDR-BT devices may
  also support dual- or quad-lane, besides single lane.
- **HDR is bus-wide:** once entered, the whole bus stays in that mode until the end
  of the transaction.
- Some CCCs can be used inside HDR modes (HDR CCC framing, B15). Generally not
  those that assign addresses, change modes or hand over the controller role.
- A target that doesn't support the mode just waits for the Exit Pattern.

**An HDR period, step by step:**

1. The controller broadcasts **ENTHDRx** (B9).
2. The bus switches to that mode (§6.1.4, B15).
3. The controller sends the first structured element of the mode: usually a command
   or header, then data from controller or target.
4. Then either the **HDR Restart Pattern** (start another HDR transfer in the same
   mode, repeatable), or the **HDR Exit Pattern**.
5. The Exit Pattern is always followed by **STOP**, which ends with Bus Free.

### 4.3.10.2 HDR exit pattern

One Exit Pattern for every HDR mode, back to SDR. It never appears in any HDR
mode's normal data or command flow. **Every target must detect it and react**,
whatever HDR modes it supports.

**The pattern:**

- starts with **SDA high and SCL low**;
- **SDA falls 4 times** while SCL stays low the whole time;
- every transition on SDA or SCL is at least **tDIG_H** apart;
- if needed, one extra edge on SCL and/or SDA first, to set each line to the right
  starting level;
- after the 4th falling edge, the controller drives SCL high and then makes a
  normal **STOP** (SDA rises while SCL is high).

The controller can also send it at any time, including from an idle bus, to
recover targets from certain error types (TE0, TE1, …; see B10).

> **RTL note.** "At least tDIG_H between transitions" applies to *both* lines.
> The reference controller's reset-pattern generator once violated the
> equivalent rule (last SDA edge and SCL rise in the same clock) and targets
> didn't recognise the pattern (B11). The Exit Pattern generator gives SDA a
> full SCL-low period per edge.

#### 4.3.10.2.1 HDR exit pattern detector

All targets **shall** include one. It must be enabled:

- **(A)** whenever any HDR mode is entered (ENTHDRx seen), or
- **(B)** whenever the target enters an error state that the Exit Pattern recovers
  (TE0, TE1, B10).

Once enabled, the target acts on the pattern. It may be implemented in logic or in
software (bit-banged). It doesn't strictly need to be disabled at other times, but
it must never trigger special actions when no Exit Pattern is expected.

**The spec's reference detector** (schematic and RTL in the spec):

- a chain of **4 flip-flops clocked by inverted SDA** (so each SDA falling edge
  shifts a 1 in);
- all flops **asynchronously reset while SCL is high**, or while the detector is
  disabled;
- the 4th flop's output means "Exit Pattern seen"; the target then waits for the
  STOP.

The asynchronous SCL reset is the clever part. In the ternary modes (not in
Basic) SCL and SDA can change at the same moment. A purely clocked detector might
never "see" SCL go high between two SDA edges, while an asynchronous reset always
reacts to SCL, even mid-sequence.

> **RTL note: two ways to build it.** The spec's version uses SDA as a clock:
> tiny, works in deep sleep, and needs careful CDC and reset-synchroniser handling
> when you bring "exit seen" into your main clock domain. The reference target
> (lab 03) instead counts SDA falls on its oversampling clock while SCL stays
> low. That's simpler to verify, but needs the fast clock running and depends on
> the synchroniser seeing every edge, which is fine for HDR-DDR and HDR-BT, but
> not proven for ternary modes.

## Check yourself

1. During HDR-DDR, could SDA ever fall 4 times while SCL is low? Why not?
2. Why must the detector be reset by SCL *asynchronously* rather than by a
   clocked "SCL high" sample?
3. A target supports HDR-DDR only, and the controller enters HDR-BT. Walk through
   what the target's logic does until the bus is back in SDR.
