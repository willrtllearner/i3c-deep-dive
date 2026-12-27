# B10 · SDR error detection and recovery

I3C Basic v1.2 §4.3.8. What each side must detect, how a confused device gets
back in step without a reset wire, and the controller's escalation ladder from
"retry" to "reset the chip". Annex D shows where each error type can occur in
each transfer type.

## 4.3.8 Error detection and recovery methods for SDR

The goal is to avoid **fatal** states: a device that has lost track of the
protocol must never misread later traffic (especially HDR traffic) as SDR and
start driving the bus. Targets and controllers each have a required set of error
types. Older spec versions called them S0…S6 (targets) and M0…M3 (controllers);
only the names changed.

### 4.3.8.1 SDR error detection and recovery methods for I3C Basic target devices

| Type | What went wrong | Detected by | Recovery |
|---|---|---|---|
| **TE0** | corrupted broadcast or address header | header is 3E/5E/6E/76/7A/7C/7F **with W**, or **7E with R** (outside ENTDAA), once the target has a dynamic address | ignore everything until the **HDR Exit Pattern** (optionally: both lines high > 60 µs, then wait for START/STOP) |
| **TE1** | corrupted CCC code | parity (T-bit) of the CCC byte | same as TE0 |
| **TE2** | corrupted write data | parity (T-bit) of a data byte | ignore until **STOP or Sr** |
| **TE3** | corrupted dynamic address during ENTDAA | PAR bit | **NACK** the address, wait for the next Sr + 7E/R and arbitrate again |
| **TE4** | something other than 7E/R after Sr in ENTDAA | header check | **NACK**, wait for **STOP** (end of DAA) |
| **TE5** | illegally formatted CCC | format check | **NACK** after its address, wait for STOP or Sr |
| **TE6** (optional) | what I drove isn't what's on the wire (read) | monitoring SDA while driving | stop driving, wait for STOP or Sr |
| **DBR** (optional) | the Active Controller has died | a controller-capable target sees no SCL after its START request | take over as Active Controller |

The pattern in that table: **the more ambiguous the error, the stronger the
resynchronisation.** A header or CCC error (TE0/TE1) means the device can't even
know whether the bus switched to HDR, so only the HDR Exit Pattern, which can
never occur in normal traffic, is safe. A data error (TE2) leaves the framing
intact, so the next Sr/STOP is enough.

#### 4.3.8.1.1 Error type TE0

If the header after a START or Sr is damaged, the target can't tell a CCC from a
private transfer. If the frame was actually `7E/W ENTHDRx`, the target would then
see HDR traffic full of what look like STARTs and STOPs, and could start driving.

**Prevention (controller side):** never use 7F, 7C, 7A, 76, 6E, 5E or 3E as a
dynamic or group address, and **never put any of them in a header with RnW = 0**,
because each is 7E/W with one bit flipped.

**Detection (target side):** once it has a dynamic address, the target treats any
of those addresses with W, or 7E with R, as TE0 in every header after START or
Sr. **Exception:** during ENTDAA, 7E/R is legal; there the target uses its TE4
detector until DAA ends. A target without a dynamic address ignores
address-related TE0.

**Recovery:** ignore the rest of the bus until the HDR Exit Pattern, or
(optionally) until both lines have been high for more than 60 µs (4.3.8.1.9),
then resume at the next START/STOP.

> **RTL note.** The reference target implements TE0 in the header decision
> (`rtl/i3c_tgt.sv`, before normal matching) and recovers through
> `S_HDR_WAIT`. `test_te0_and_ce2_recovery` sends a `3E/W` header and checks
> that all targets go deaf, the next 7E is NACKed, and the controller's CE2
> recovery brings them back.

#### 4.3.8.1.2 Error type TE1

A parity error on the CCC code: same problem (it could have been ENTHDR), same
recovery: HDR Exit Pattern, or the optional 60 µs rule.

#### 4.3.8.1.3 Error type TE2

Parity error on write data: wait for STOP or Sr. If it happened inside a CCC, the
target either keeps the CCC state until the CCC ends at an Sr (so the next
direct segment still works), or drops everything until STOP.

#### 4.3.8.1.4 Error type TE3

PAR error on the assigned address during ENTDAA: NACK after PAR, then join the
next `Sr + 7E/R` round with the same PID (it will win again). Paired with the
controller rule from B5: a second NACK ends DAA with an error.

#### 4.3.8.1.5 Error type TE4

During ENTDAA, any header after Sr other than 7E/R: NACK it and wait for STOP,
which also ends DAA mode.

#### 4.3.8.1.6 Error type TE5

Illegally formatted CCC: NACK after the dynamic address, wait for STOP or Sr.
Examples: W to a GET-only CCC (GETBCR), R to a SET-only CCC (SETGRPA). Inside a
CCC, keep the CCC state until it ends with Sr, or stop at STOP.

Don't confuse it with a correctly formatted but **unsupported** CCC, which is
handled by the NACK rules in B8 (4.3.7.2.2). On the wire both look like a NACK.

#### 4.3.8.1.7 Error type TE6 (optional)

A flipped RnW bit can make the target think it's reading while the controller
writes, so both drive SDA. A target *should* monitor every bit it drives during
reads; a mismatch is TE6: stop driving, let the controller finish, wait for STOP
or Sr (inside a CCC, keep or drop the CCC state as for TE2). It doesn't apply to
ENTDAA arbitration, where losing is normal. The controller sees the same
collision as CE1.

#### 4.3.8.1.8 Error type DBR (optional)

**Dead Bus Recovery**: a controller-capable device acting as target takes over a
bus whose Active Controller has died.

1. It pulls SDA low (IBI or CR request) and starts a timer.
2. If SCL hasn't gone low within **50 ms** (tCAS max for ENTAS3), it assumes the
   Active Controller is dead.
3. It switches to controller mode, checks SCL is **still high**, and pulls SCL low
   to complete the START. If SCL isn't high, someone else already took over: go
   back to target mode.
4. After the START it may check targets' status, run ENTDAA, and use the last
   DEFTGTS it saw to assign addresses properly.

A controller-capable target may watch the bus all the time and apply the same
50 ms test when *any* target pulls SDA low. If the old controller comes back
and sees activity, it must assume it has lost the role. The Primary Controller
uses a similar procedure after a whole-target reset (B11, 4.3.9.4.1).

#### 4.3.8.1.9 Optional recovery method for error types TE0 and TE1

Instead of waiting for the HDR Exit Pattern, a target may leave TE0/TE1 when
**both SCL and SDA have been high for more than 60 µs**, then resume at the next
START/STOP. Why 60 µs: the slowest HDR clock is 10 kHz (100 µs period), HDR-DDR
keeps roughly 50% duty cycle even at slow rates, so 60 µs of both lines high
can't happen inside HDR. Timing can start whenever both lines are high; no
particular pattern is needed.

> **Design note.** The 60 µs rule makes a target recover on its own when the
> controller doesn't send Exit Patterns. It costs a timer that runs while SCL is
> idle, which a target already has if it does IBIs or Hot-Join.

### 4.3.8.2 SDR error detection and recovery methods for I3C Basic controller devices

| Type | What went wrong | Recovery | Required? |
|---|---|---|---|
| **CE0** | illegally formatted CCC response (e.g. 1 byte from GETMWL instead of 2) | stop, STOP, retry | yes |
| **CE1** | monitoring: what it drove isn't on the wire (not in DAA arbitration) | stop, STOP, retry | should |
| **CE2** | no ACK on the 7E broadcast | send **HDR Exit Pattern + STOP** | yes |
| **CE3** | the new controller doesn't drive the bus after a handoff | take the role back | yes |

#### 4.3.8.2.1 Error type CE0

An illegally formatted CCC response, such as GETMWL returning one byte instead of
two: stop, STOP, retry the whole transfer.

#### 4.3.8.2.2 Error type CE1 (optional)

The controller should monitor every bit it drives (outside DAA arbitration). A
mismatch, typically from a target that misread RnW or ACK/NACK, including in IBIs,
is CE1: stop, STOP, retry. It's not expected behaviour; it means a bit was
corrupted.

> **RTL note.** The reference bit engine compares the pad with what it drove on
> every push-pull bit (`mism`) and the sequencer aborts with
> `ST_ABORTED` and a STOP. Retrying is left to the command issuer (software,
> or an HCI front end).

#### 4.3.8.2.3 Error type CE2

**No target ACKed 7E.** Every healthy I3C target ACKs 7E, so silence means they
are all stuck: in TE0, TE1, TE2, TE5 or TE6, or an HDR mode they think is still
running. The controller sends the **HDR Exit Pattern followed by STOP**. That is
the universal "everyone resync" action.

> **RTL note.** The first reference controller returned a status and sent only a
> STOP. Now a NACKed 7E jumps straight to the Exit Pattern (`EXIT` state)
> before the STOP; `test_ce2_recovers_te1_without_manual_exit` shows a TE1
> recovering without software help.

#### 4.3.8.2.4 Error type CE3

After a handoff (B18) the old controller releases SCL and its open-drain
pull-up, but **keeps watching** for the new controller's first START.

- If none comes within the **handoff period** (at least **100 µs**, or longer if
  the new controller asked for it with GETMXDS(CRHDLY), see B9), it **tests** the
  new controller:
  1. pull SDA low (another target may have done so already, with the same effect);
  2. wait 100 µs or the CRHDLY activity-state time, whichever is longer;
  3. if the new controller pulls SCL low: success (that's a START), release SDA;
  4. if not: the old controller pulls SCL low itself and takes the role back. The
     new controller has failed its obligation and returns to (or stays) a target.
- Whoever wins becomes Active Controller and must assert it with a valid header:
  it drives 7E. A target may win that header with an IBI; if nobody does and it
  has nothing to send, a STOP is enough.
- If the old controller had to take the role back, it should find out why (e.g.
  GETSTATUS to the would-be controller).

#### 4.3.8.2.5 Controller error detection and escalation handling

When a private message isn't ACKed (and SDA isn't stuck, see next section), and
the target is in activity state 0, no GETMXDS turnaround is pending, and the
target hasn't announced a lower activity state, the controller escalates:

1. If the target is known to need time sometimes: **retry after a short delay**.
2. Otherwise **GETSTATUS**: a lightweight probe that doesn't involve the target's
   inner system, which may be what's busy.
3. Then **CE2 handling**: `S 7E/W ACK-or-NACK, HDR Exit Pattern, STOP`. Sending 7E
   first avoids colliding with an incoming IBI; the ACK value doesn't matter.
   This rules out a target that thinks the bus is in HDR.
4. Still dead? It depends on **BCR[3] (offline capable)**:
   - **Not offline-capable:** slow the clock (frequency or duty cycle); then
     **Target Reset** (first a peripheral reset, then the second pattern escalates
     to a chip reset, B11); after that it's outside the spec.
   - **Offline-capable:** if it's woken by Target Reset, use that. If it's known
     to have a long wake time and to monitor the bus meanwhile, retry later (it
     may IBI when ready). Otherwise **mark it offline**, keep or recycle its
     address, and expect a **Hot-Join** when it returns.

#### 4.3.8.2.6 Controller stuck SDA handling

When SDA is stuck low (not just an unresponsive target):

1. **An I2C device reading** holds SDA low: send **9 SCL clocks** so it reaches the
   9th bit, sees a NACK and lets go.
2. **An I3C target in an SDR read** holds SDA low: clock **one bit at a time (up to
   8)**, because it must drive SDA high for its T-bit; when SDA goes high, abort by
   pulling SDA low while SCL is high.
3. If that fails: **hold SCL (high or low) for 150 µs**. A target with the
   read-abort watchdog (B3, 4.3.2.3) releases SDA.
4. SDA high, but the target doesn't abort when the controller drives SDA low at a
   T-bit: first the 150 µs hold; then drive SDA low on **each** SCL high for up to 8
   more clocks, which catches the T-bit even if framing is misaligned (this risks
   driving against the target, so a weaker drive strength may be used).
5. HDR-DDR read gone wrong: see B16 (§6.2.3.5).

None of this resets the target; that's B11's job.

#### 4.3.8.2.7 Controller recovery after a crash or unexpected reset

A controller that rebooted doesn't know the bus state. After trying to make it
Bus Free (SCL high, SDA pulled up) and waiting:

- **SDA high and the controller alone controls it:** normal. Send an **HDR Exit
  Pattern** to be safe, then re-initialise (RSTDAA etc.).
- **SDA high, but a target is holding it high** from an interrupted read. Detect it
  with a weak pull-down while the pull-up is off (if the line falls, nobody is
  driving), or by driving low (accepting about 4 mA of fight), or by driving low
  with reduced strength. If it's held high, use step 4 of the stuck-SDA procedure.
  HDR-DDR needs up to 16 clocks here (10 for the data preamble, 16 if it was in the
  last data into the CRC).
- **SDA low:** drive SCL low. If SDA is released, a target was making a request
  (IBI/CR/HJ): continue the START or send STOP, then restart the bus by NACKing
  requests and sending RSTDAA. If SDA stays low, send **19 or more** SCL clocks,
  and once SDA is high make sure 19 clocks passed with SDA high (covers HDR-DDR).
  Then check SDA isn't held high (as above), and send an HDR Exit Pattern in case
  the bus was in HDR-DDR.

> **Design note.** Every one of these procedures needs the controller to drive
> SCL and SDA "by hand": single clocks, holds, patterns. Build a **bus-recovery
> microsequencer** into the controller (or expose a bit-bang mode). The MIPI HCI
> spec standardises exactly this as internal control sub-command 0x5,
> "Controller SDA Recovery or Bus Reset" (H11).

## Check yourself

1. Why does TE2 recover at the next Sr, but TE1 needs the Exit Pattern?
2. A target is in TE0. The controller sends `S 7E/W`. What does the target do,
   what does the controller see, and what does it do next?
3. Your target has no free-running clock. Which recovery methods can it still
   support, and which TE types become dangerous?
4. Write the escalation sequence for an offline-capable target that stopped
   answering, assuming it monitors the bus while waking.
