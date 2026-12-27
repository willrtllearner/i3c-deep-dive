# B11 · Target reset

I3C Basic v1.2 §4.3.9. An in-band reset with no extra wire and no timing-based
"break": a configurable action (RSTACT) plus a unique bus pattern that triggers
it, with a default escalation that works even on a target too broken to
understand RSTACT.

## 4.3.9 Target reset

The mechanism lets the controller:

- reset **selected** targets and leave others alone;
- choose the **level**: just the I3C peripheral, up to the whole device;
- support the **escalation** ladder from B10, including targets stuck in TE0/TE1.

It rests on four ideas: the uniqueness of the HDR Exit Pattern (the reset pattern
is a longer variant of it), an in-band **Target Reset Pattern** that triggers the
action (no hold-the-line-low timing as in UART breaks), a **default action** used
when nothing was configured, and the escalation path. It covers three cases:
recovering a hung I3C peripheral, recovering a more seriously broken chip, and
waking a device from its deepest sleep with very little always-on logic.

### 4.3.9.1 Theory of operation

**What the controller sends:**

1. START.
2. Zero or more messages, including RSTACT CCCs (broadcast and/or direct), each
   optionally ending with an Sr. **No STOP here.**
3. The Target Reset Pattern, which ends with Sr + STOP and triggers the action.
4. Leave the bus free long enough for the resets to complete.
5. START with an address header (7E or any other).

**RSTACT and the pattern must be in the same frame**, because:

- a working target **cancels its configured RSTACT at the first SCL falling edge
  after a START** (not after an Sr). If a STOP and a new START came in between,
  the configuration would be gone: that protects against a stale RSTACT
  triggering a reset much later;
- neither I3C nor I2C defines what "SCL falls from Bus Free" means, so devices
  might misbehave;
- the pattern ends with STOP, leaving a clean bus for targets that were and
  weren't reset;
- after a STOP a target might pull SDA low (IBI) and spoil the pattern.

**What the target does when it sees the pattern:**

- **RSTACT configured and understood:** perform that action (which may be "no
  reset").
- **In deepest sleep:** may wake up (with or without a reset, 4.3.9.5).
- **No RSTACT received, or too broken to process it:**
  - the **first** pattern: **reset the I3C peripheral** (and tell the application,
    via an internal interrupt, to reconfigure it);
  - a **second** pattern with **no RSTACT or GETSTATUS in between**: **reset the
    whole chip**, as if an SRSTn pin had been asserted.

The configured action is cleared at the first SCL fall after a START. What a
peripheral reset keeps (including the dynamic address) is up to the implementer,
within the limits of Table 45 below. If it clears the dynamic address it must
take part in the following ENTDAA; if it keeps it, it must not.

> **RTL note.** The reference target implements exactly this flow:
> `rst_cfg` (nothing configured / "no reset" / "reset peripheral") and
> `escalate` in `rtl/i3c_tgt_ccc.sv`; `clr_rstact` pulses at the first SCL fall
> after a START; the pattern detector is in `rtl/i3c_cond_det.sv`. Tests:
> `test_rstact_peripheral_reset_in_one_frame`,
> `test_rstact_none_and_cleared_by_start` (proves the "cleared by START" rule),
> `test_target_reset_default_escalation` (peripheral reset first, chip reset on
> the second pattern, cancelled by a GETSTATUS in between).

### 4.3.9.2 RSTACT CCC

Three forms (full definition in B9, 4.3.7.3.23):

- **broadcast**: configure the action for all targets;
- **direct write**: configure it for selected targets;
- **direct read**: read reset recovery times (peripheral, whole device, debug
  adaptor) or the currently configured action.

### 4.3.9.3 Target Reset Pattern

**14 SDA transitions while SCL stays low (SDA ends high), then an Sr and a STOP
with SCL held high.** STOP triggers the action. It's easy to tell apart from the
shorter HDR Exit Pattern (4 falling edges) and from the HDR Restart Pattern.

Rules around it:

- Every transition on SDA and SCL respects **tDIG_H min**, as for the Exit and
  Restart patterns.
- **Race with a target request.** If a target pulls SDA low *before* the
  controller pulls SCL low to start the pattern, the controller must **cancel** the
  pattern and run the arbitrable header (serve the IBI/HJ/CR), end the frame with a
  STOP, and only then send the pattern. It may send DISEC first to keep requests
  away. If the controller pulled SCL low first, targets must not pull SDA low and
  must wait until the pattern ends.
- **From idle:** after pulling SCL low, the controller checks SDA to make sure no
  target pulled it low at the same moment (allowing for propagation delay, so it
  should wait a little before the first SDA transition); if one did, cancel and
  serve the request.
- The controller can send the pattern at any time to reset all targets.

> **RTL note.** The first reference implementation put the 14th SDA edge and the
> SCL rise in the **same clock**, so targets counted only 13 transitions and
> nothing happened. The fix adds a full quiet low period before SCL rises. It's a
> concrete case of the tDIG_H rule above (`RP_TOG` in
> `rtl/i3c_ctrl_biteng.sv`).

**Scope of each reset type:**

| DB | Reset type | Dynamic address reset? | All target configuration reset? | Other chip logic? |
|---|---|---|---|---|
| 0x00 | no reset | no | no | no |
| 0x01 | I3C peripheral | optional | optional | no |
| 0x02 | whole target (optional to support) | **required** | **required** | optional |
| 0x03 | Debug Network Adaptor | no | no | debug logic |
| 0x04 | Virtual Target Detect | no | no | no |
| 0x05–0x3F / 0x40–0x7F | reserved / vendor | – | – | – |

"Configuration" means everything set by MIPI CCCs: ENEC/DISEC, ENTAS0–3, SETMRL,
SETMWL, ENTTM and ENDXFER. A peripheral reset may reset some or all of it; a
whole-target reset should reset all of it. Resetting the dynamic address also
resets group addresses. Targets built to v1.1.1 or earlier may behave differently
(the rules weren't this clear); new designs follow v1.2. Composite devices with
Virtual Targets have extra rules, especially for broadcast RSTACT (see the
Virtual Devices application note).

### 4.3.9.4 Whole target reset behavior

Reached by escalation (second default pattern) or by RSTACT DB 0x02. The target
clears its **entire I3C configuration**, as after a full reset. Implementers may
also include a chip-wide reset, assumed to behave like an SRSTn pin:

- it's a warm reset (power stays on), so start-up behaviour is the
  implementation's business;
- the target needs a new dynamic address (ENTDAA), since all its I3C logic was
  reset;
- what happens after that (e.g. re-download RAM firmware, re-calibrate a sensor)
  is up to the driver and any higher-level protocol.

A chip reset is not mandatory. Vendors may also assign one of the vendor RSTACT
codes (0x40–0x7F) to a dedicated full-chip reset instead of using 0x02.

#### 4.3.9.4.1 Primary Controller behavior after whole target reset

Special case: the Primary Controller was acting as a target (someone else was
Active Controller) and got reset. When it wakes up without knowing why:

1. Monitor SCL for **tIDLE**. Any activity means it is not the Active Controller.
2. If the bus is silent: drive SDA low (if not already low) and wait **50 ms** (tCAS
   max for ENTAS3).
3. If no Active Controller answers by pulling SCL low, assume it is the Active
   Controller: drive SCL, broadcast **RSTDAA** and re-initialise the bus.

This mirrors Dead Bus Recovery (DBR, B10).

### 4.3.9.5 Wake from target reset behavior

The spec doesn't mandate how waking from deepest sleep by the reset pattern works.
Three common behaviours:

| Behaviour | What survives | What the controller must do |
|---|---|---|
| **Wake performs reset** | nothing (dynamic address lost) | run ENTDAA; the target should send a Hot-Join request if it supports Hot-Join |
| **Wake with state restoration** | critical state (normally the dynamic address) saved outside the target (always-on flops, RTC domain) and restored | nothing: like waking from offline; no Hot-Join needed |
| **Wake with state preserved** | everything, via state-retention flops or by never really cutting power | nothing: like a light sleep |

> **Design note.** The reset-pattern detector is tiny (a transition counter plus
> an Sr/STOP check). That's why the spec suggests it as a deep-sleep wake source
> with minimal always-on logic: keep only the detector and the pad receivers
> powered.

## Check yourself

1. A target is stuck in TE1 and can't decode CCCs. The controller sends broadcast
   RSTACT(0x01) and the pattern. What happens, and why does it still work?
2. Why does the RSTACT configuration clear on the first SCL fall after a START,
   rather than on the STOP?
3. Two default patterns are sent, with a GETSTATUS to an *unrelated* target in
   between. Does the target escalate to a chip reset? (Think about who receives
   that GETSTATUS.)
