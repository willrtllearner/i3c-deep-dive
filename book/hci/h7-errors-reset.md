# H7 · Error handling, interrupts, Target Reset and bus recovery

MIPI I3C HCI v1.2 §6.13–§6.15. What the controller does on an error, the
ERR_STATUS codes and when HCI requires each, command-sequence stall and timeout handling,
the four-register interrupt model, the **atomic Target Reset transaction** (RSTACT +
Target Reset Pattern) with its partial-success rules, and the recovery procedures (stuck
SDA, forced STOP, CE2 exit, bus reset after a crash).

## 6.13 Error Handling

**The general approach:**

- **Any detectable error → an error code in the Response Descriptor** (ERR_STATUS, H11 §8.5;
  code meanings in **TCRI §6.4**). The response raises an interrupt, and **the controller halts
  processing** so the driver can deal with it.
  - **PIO:** the command/response queues halt, shown by **HC_CONTROL.RESUME** (reads 1 =
    suspended). The driver recovers, then resumes.
  - **DMA:** **the bundle that ran the failed command halts** (its **RH_CONTROL.RS** clears).
    Some errors halt **all** bundles, shown by HC_CONTROL.RESUME. The driver recovers and
    restarts the affected bundles.
- **After a failed write**, the driver should send **GETSTATUS** to the device to learn its
  overall error state.
- **IBIs:** errors in IBI reception are flagged **in the IBI Status Descriptor**.
- **The controller never sends GETSTATUS or other health checks on its own.** That's the
  driver's job, followed by whatever bus or controller recovery is needed.
- **Debug extended capability:** optionally **MX_ERROR_COUNTERS.CE2_ERROR_COUNT** (and other
  counters). **They clear on read**, so software must keep any running totals.
- **Unrecoverable internal error:** the controller **stops** and raises
  **INTR_STATUS.HC_INTERNAL_ERR_STAT**.

### 6.13.1 Error Status Codes in Response Descriptor

The general code list is in TCRI §6.4.1. HCI adds **when** some of them must be reported.
Read the two together. The codes that appear in HCI:

| Code | Name | Typical cause |
|---|---|---|
| 0x0 | SUCCESS | – |
| 0x4 | **ADDR_HEADER** | nobody ACKed the **7E** header |
| 0x5 | **NACK** | target NACKed its address (after retries) |
| 0x6 | **OVL** | PIO Tx underflow / Rx overflow; atomic reset failed for lack of commands |
| 0x8 | **HC_ABORTED** | host abort, ring abort, or a command rejected inside an atomic sequence |
| 0x9 | **BUS_ABORTED** | early termination by another device |
| 0xB | ABORTED_WITH_CRC | (HDR-BT only) **not used in HCI v1.2** |
| 0xC–0xF | **transfer-type specific** | combo commands, atomic reset outcomes (0xC CMD_UNDERFLOW, 0xD SEQ_CANCELLED), handoff failures |

#### 6.13.1.1 Address Header Error

**0x4 ADDR_HEADER** in SDR: **no target ACKed 7E** before a private transfer that the bus logic
prefixed with 7E **automatically**, either because **HC_CONTROL.IBA_INCLUDE = 1** ("include
broadcast address" before every private transfer), or because software enabled automatic 7E
headers with an **Internal Control Command** (H11 §8.4.2). See TCRI §6.4.1.4. (It's also the
code for a NACKed 7E before ENTDAA, SETDASA or SETAASA, H2.)

> **Why IBA_INCLUDE exists.** Starting each private transfer with `S 7E/W Sr addr` instead of
> `S addr` costs 10 bits, but it means no target can win arbitration with an IBI against your
> address and the address goes out push-pull. It's B3's trade-off, offered as one
> controller-wide switch.

#### 6.13.1.2 Overflow/Underflow Error

**0x6 OVL**:

- **PIO:** Tx data buffer **underflow** during a write, or Rx data buffer **overflow** during a
  read (H5 §6.8.1). **Doesn't occur in DMA mode**: the data is in host memory, not fed through
  registers.
- **Atomic Target Reset transaction:** reported on the **closing Internal Control command** when
  the sequence was **only partially successful**: the command queue/ring ran dry before the end,
  but some transfers had already gone out, and the controller judged it safe to send the Target
  Reset Pattern after the partial sequence instead of letting the stall become a timeout
  (§6.15.1.2). Transfers **rejected** because of the underflow report **0x8**.

> **Spec tension.** §6.15.1.2 assigns these outcomes the other way round: **0xC
> (CMD_UNDERFLOW)** for underflow *with* partial success (pattern sent), and **0x6 (OVL)** for
> underflow *without* the pattern (the stall became a timeout). The §6.15.1.2 flow is the more
> detailed, normative-looking one; implement that and handle both codes in the driver.

#### 6.13.1.3 Host Controller Aborted

**0x8 HC_ABORTED**: PIO → aborted by the **Host Controller Abort** (H5 §6.8.4). DMA → by the
Host Controller Abort **or a Ring Abort** (H4 §6.6.6).

#### 6.13.1.4 Bus Aborted

**0x9 BUS_ABORTED**: the transaction was ended by **early termination from another device**: a
**monitoring device** aborting it, or the **target's early-termination pattern** ending a write
(H5 §6.8.6).

#### 6.13.1.5 Aborted with CRC

**0xB ABORTED_WITH_CRC** is **not supported**, because HDR-BT isn't supported in HCI v1.2.

#### 6.13.1.6 Transfer Type Specific

**0xC–0xF** for special command variants or modes:

- **Combo transfer commands:** see TCRI §6.4.1.2.
- **Atomic Target Reset transaction:** **0xC or 0xD** on the closing Internal Control command
  when the reset **was not performed as requested**: cancelled early by software, or the queue/ring
  underflowed before the end (§6.15.1.2). Transfers rejected for underflow → **0x8**. Other
  transfer errors use their usual codes.
- **Passing the Controller Role** (GETACCCR): **0xC or 0xD** depending on the failure (H9 §6.17.2).
  A **NACK** of GETACCCR is **0x5**.

### 6.13.2 Errors Due to Command Sequence Stall or Timeout

The situation: a sequence's last queued command had **TOC = 0**, the queue or ring has run
dry, and the TOC = 1 command hasn't arrived. The bus logic can:

- **SDR:** **stall SCL** at the allowed points, within the I3C limits (B21);
- **HDR:** use the mode's stall method if supported and enabled (e.g. DDR clock stalling,
  B16); otherwise **terminate with the HDR Exit Pattern**.

(General requirements: TCRI §6.4.2.) HCI adds:

| Event | Report |
|---|---|
| **Stall** (temporarily mitigated by holding the clock) | warning: **INTR_STATUS.HC_WARN_CMD_SEQ_STALL_STAT** |
| **Stall becomes a timeout** | possible error: **HC_ERR_CMD_SEQ_TIMEOUT_STAT**, plus optionally **HC_SEQ_CANCEL_STAT** (the sequence ended before TOC = 1) |

**After a timeout**, software may keep queueing commands. The controller **starts a new
transaction with the next command**, **unless**:

- the last response before the timeout reported a **transfer error**;
- it was inside an **atomic Target Reset transaction** that timed out (it then rejects commands
  until the closing Internal Control command);
- **HC_CONTROL.HALT_ON_CMD_SEQ_TIMEOUT = 1** (also spelled HALT_CMD_SEQ_TIMEOUT in one place);
- any other transfer, mode-specific or controller interrupt was asserted.

**HALT_ON_CMD_SEQ_TIMEOUT:**

| Value | Behaviour | When to use |
|---|---|---|
| **1** | **halt** after an unavoidable timeout. **Nothing after the forced STOP/Exit runs** until software recovers. | content protocols that **need** continuous framing (a forced STOP between transfers would break the target's state machine) |
| **0** | report the error, then **carry on** with the next queued command | ordinary transfers where continuous framing is only an optimisation |

The **atomic Target Reset** transaction always follows its own rules, whatever this field says.

## 6.14 Interrupts

**Every interrupt register set has four registers:**

| Register | Role |
|---|---|
| **Interrupt Status** | latched events; **cleared by writing 1**, or **automatically** by consuming the queue/FIFO that caused it |
| **Interrupt Status Enable** | whether an event (or a **force**) may **set** the status bit at all |
| **Interrupt Signal Enable** | whether a status bit going **0→1** raises the **host interrupt** |
| **Interrupt Force** | software writes 1 to simulate the event (debug) |

```
source ──► [Status Enable] ──► Status bit ──► [Signal Enable] ──► interrupt to host
force  ──►        ▲                 │
                  └────── (W1C or consume) clears ──┘
```

- For interrupts: enable **both** status and signal. For **polling**: enable only status, and
  poll it.

| Register set | Count | Registers |
|---|---|---|
| General controller errors/events | 1 per HC | INTR_STATUS … INTR_FORCE (H10 §7.4.7–7.4.10) |
| PIO queue events / PIO errors | 1 per HC (if PIO) | PIO_INTR_* (§7.5.9–7.5.12) |
| Ring bundle events / ring errors | 1 **per ring header** (if DMA) | RH_INTR_* (§7.6.10.4–7.6.10.7) |

Some sets also carry **warnings** (configuration problems, conditions that may *become*
errors), often paired with a matching **error** that may stop processing. A warning is usually
a short-lived condition that would turn into an error without mitigation. **Enable and log
warnings**: they show marginal configurations before they fail.

> **Driver pattern.** Leave both enables on for errors, completions and IBIs. For
> warnings, enable status only and read them in a periodic health check: you get
> visibility without interrupt storms.

## 6.15 Target Reset and Bus Recovery

The controller **shall** support several ways to send the Target Reset Pattern and to recover
the bus. These are **required for I3C v1.1.1+ compliance**, and use **Internal Control
Command sub-commands** (H11 §8.4.2) that implementers must support.

### 6.15.1 Target Reset Pattern

I3C's Target Reset flows (B11) are driven with an **Internal Control Command, MIPI_CMD = 0x4**:
the **Target Reset Command Descriptor**. Its **RESET_OP_TYPE** (bits 13:12) selects the
operation.

#### 6.15.1.1 Reset I3C Peripheral or Reset Whole Chip

- **RESET_OP_TYPE = 0x0**: send a **Target Reset Pattern**.
  - **One** such command → **reset the I3C peripheral** (the default action).
  - **Two in a row** (nothing in between) → **reset the whole chip** (the default escalation).
- It's sent **when the command is processed and the bus is free**. The bus logic drives **START**,
  sets up the bus, sends the **pattern**, then **Sr**, then **STOP** (as in B11).

#### 6.15.1.2 Configure Target for Target Reset Action

To use **RSTACT** (configure a specific reset action, then the pattern) in **one SDR frame**, as
I3C v1.2 requires, software sends an **atomic Target Reset transaction**:

```
[Internal Control: Target Reset, RESET_OP_TYPE=0x2]      ← enter Critical Section
[Transfer: Broadcast RSTACT DB=0x00        TOC=0]        ← recommended first
[Transfer: Direct SET RSTACT DB=x → tgt A  TOC=0]
[Transfer: Direct SET RSTACT DB=y → tgt B  TOC=1]        ← pattern sent after this
[Internal Control: Target Reset, RESET_OP_TYPE=0x3]      ← leave Critical Section (always gets a response)
```

**Entering (0x2)** puts the controller in a **Critical Section**: special handling until 0x3.
**While inside:**

- **everything else is suspended**: in DMA, the other active bundles are suspended from the
  start until the end;
- **SDR transfers only** (any supported rate). **HDR commands are rejected**;
- **Internal Control commands other than the closing 0x3 are rejected**;
- allowed transfers: a sequence of **broadcast and/or direct SET RSTACT** CCCs.

**The "partial success" flag:**

- set if the **first** transfer is a **broadcast RSTACT with DB 0x00**;
- not set if the first broadcast has a non-zero DB, or there's no broadcast;
- **cleared for good** if a later broadcast with a non-zero DB appears.

A "partial success" sequence is a prefix of [broadcast DB 0x00, direct SETs…] that includes at
least one direct SET. (Broadcast DB 0x00 tells everyone "no reset action". Each direct SET then
arms one target, so a prefix is still a coherent configuration.)

**Outcomes:**

| Situation | Controller action | Closing (0x3) response |
|---|---|---|
| **All transfers OK**, the last has TOC = 1 | **send the Target Reset Pattern** after that segment, then Sr + STOP | **0x0 SUCCESS** |
| **0x3 arrives before any valid RSTACT transfer** (software cancelled deliberately, not a timeout) | cancel the Critical Section, **no pattern** | **0xD SEQ_CANCELLED** |
| A transfer gets **NACK** (after retries; direct CCCs get the mandatory retry, H6 §6.10) | stop processing as usual, **no pattern** | **none**: processing is halted by the NACK. The driver recovers. |
| A transfer fails for **another reason** | stop, **drive STOP**, cancel the action, **no pattern**, leave the Critical Section | (the failed transfer reports its error) |
| **Queue/ring runs dry, partial-success flag set**, and the broadcast plus ≥1 direct SET have been sent (the last processed had TOC = 0) | **before the stall becomes a timeout, send the pattern** after the last successful direct SET, then Sr + STOP; **HC_WARN_CMD_SEQ_STALL_STAT**; reject later commands (**0x8**) until 0x3 | **0xC CMD_UNDERFLOW** (partial success) |
| **Queue/ring runs dry, no partial-success flag** | **no pattern**, let the stall time out, **STOP**; **HC_SEQ_CANCEL_STAT** + **HC_ERR_CMD_SEQ_TIMEOUT_STAT**; reject later commands (0x8) until 0x3 | **0x6 OVL** (no reset action) |

- **The closing 0x3 always gets a response**, success or sequence-related error, **except** when a
  transfer inside failed with **0x5 NACK** or **0x4 ADDR_HEADER** (processing halted).
- **Any target failing to ACK or respond** → no pattern, leave the Critical Section, **STOP
  immediately even if that command had TOC = 0**, report the error on that transfer, raise
  **HC_SEQ_CANCEL_STAT**. Software should find out why.
- All transfers inside get **normal responses**. The controller watches each direct SET's address
  ACK: all ACKed means each target is ready, so **one pattern instead of a plain STOP**.

**Software rules:**

- broadcast and direct SET RSTACT only, **continuous framing**, **SDR only**;
- with 2 or more transfers: TOC = 0 … TOC = 1;
- use **Immediate Data Transfer Commands**; other types not recommended; **no combo commands**;
- **first: broadcast DB 0x00** (all targets: no reset action), **only once, first**; other broadcast
  DBs are not recommended;
- then **direct SETs** to individual targets.

**Reading the results:**

- a response to the closing 0x3 means the controller is back to normal processing;
- non-zero → decide using that code **and** each transfer's own code;
- a halt due to a NACK inside → **run error recovery**.

> **Why so elaborate?** I3C v1.2 says the configured reset action only takes effect if
> RSTACT and the pattern are **in the same frame** (B11, Annex A). A software-driven queue can
> run dry mid-frame. The critical section plus partial-success rules let hardware either
> finish safely (with a coherent prefix) or cancel cleanly, never leaving targets armed with a
> half-written configuration and no pattern.

### 6.15.2 Controller SDA Recovery or Bus Reset Procedures

The I3C v1.1.1+ recovery procedures (stuck SDA, bus reset after a controller reset) are driven
by an **Internal Control Command, MIPI_CMD = 0x5**: the **Recovery Reset Command Descriptor**.
**REC_RESET_PROC** (bits 15:12) selects the procedure, and **SCL_SPEED** (bits 19:16; the
text says "[9:16]" once, a typo) the clock speed, encoded like the command MODE field.

| REC_RESET_PROC | Procedure | Section |
|---|---|---|
| 0x0 | stuck SDA, **I²C** device being read | 6.15.2.1 |
| 0x1 | stuck SDA, **I3C SDR** read | 6.15.2.1 |
| 0x2 | stuck SDA, **I3C HDR-DDR** read | 6.15.2.1 |
| 0x4 | **force a STOP** | 6.15.2.2 |
| 0x5 | **HDR Exit Pattern** (CE2 recovery) | 6.15.2.3 |
| 0x7 | **bus reset after a controller crash or unexpected reset** | 6.15.2.4 |

#### 6.15.2.1 Recovering from a Stuck SDA Lane

A target holding SDA low (typically stuck mid-read): pick the procedure by what was being read:
**0x0 I²C**, **0x1 I3C SDR**, **0x2 I3C HDR-DDR**. Choose an SCL speed the target supports. (In
I3C the controller clocks SCL until the target lets SDA go: for example, 9+ clocks for I²C, or
the 19-clock all-ones run after a DDR read error, B16 §6.2.3.5.)

#### 6.15.2.2 Forcing a STOP Condition

For non-responsive targets or other transmission errors: **0x4**. The bus logic **forces a STOP
after the previous transfer**. If **SDA and SCL are already both high**, it drives **START + 7E +
STOP**, so a STOP **always** goes out, whatever came before (even after a long bus-free period).
Use an SCL speed suitable for the non-responsive target, or for the slowest device.

#### 6.15.2.3 CE2 Error Handling for a Non-Responsive I3C Target

If a target doesn't respond to a private read or write, send the **HDR Exit Pattern** (**0x5**):
the I3C CE2 recovery (B10). **Supported even if the controller has no HDR modes.** Use an SCL speed
the target supports.

> This is exactly what this course's controller does automatically for a NACKed 7E (CE2,
> `rtl/i3c_ctrl.sv` state `EXIT`). HCI makes it an explicit software-requested procedure.

#### 6.15.2.4 Controller Recovery After Crash or Unexpected Reset

If the controller crashed or was reset and **doesn't know the bus state**, it must find out. Use
**0x7 Bus Reset** (I3C §5.1.10.2.7: establish a known state, e.g. Exit Pattern + STOP, before
normal traffic). SCL speed: the **slowest** device's.

> **Recovery ladder for a hung bus.** (1) Force STOP (0x4). (2) If SDA is still low:
> stuck-SDA recovery by device type (0x0/0x1/0x2). (3) HDR Exit (0x5) in case a target
> thinks it's in HDR. (4) Target Reset Pattern (§6.15.1.1); twice for a whole-chip reset.
> (5) After a controller reset: bus reset (0x7), then RSTDAA and re-enumerate if needed.

## Check yourself

1. Which interrupt registers must be enabled for interrupt-driven operation, and which for
   polling?
2. In an atomic Target Reset transaction, the broadcast RSTACT DB 0x00 and one direct SET have
   been sent when the ring runs dry. What does the bus see, and which codes come back?
3. Why does the closing Target Reset command get no response when a transfer inside it NACKs?
4. When should a driver set HALT_ON_CMD_SEQ_TIMEOUT?
