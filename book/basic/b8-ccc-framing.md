# B8 · CCC formats and framing

I3C Basic v1.2 §4.3.7 (intro), §4.3.7.1, §4.3.7.2 and §4.3.7.4. The grammar
every Common Command Code follows: how a CCC frame is built, where it ends,
what a target does with codes it doesn't know, defining bytes, the GET retry
model, and CCCs sent to group addresses.

## 4.3.7 Common Command Codes (CCC)

CCCs are I3C's standard command set. In **SDR** each CCC is Required,
Conditionally required or Optional for a target (the full table is in B9). In
**HDR** modes a target need not support any CCC: each vendor chooses per mode
(HDR CCC framing is in B15).

- **Broadcast CCCs** go to all targets and are always *writes*.
- **Direct CCCs** go to one target (by dynamic address; some direct writes may
  also go to a group address). Only the addressed target answers. Three kinds:
  Read (GET), Write (SET) and Read/Write.

### 4.3.7.1 CCC command formats

In SDR a CCC **always starts with the broadcast header `7E/W`** after a START or
Sr. Every target recognises 7E, its own dynamic address (once assigned) and any
group addresses it holds. 7E was chosen because I2C devices never answer it.

Generally, CCCs that assign addresses, change the bus mode or hand over the
controller role are **not allowed inside HDR modes**. The controller issues CCCs
both before and after addresses are assigned.

**Four categories and how each one ends:**

| Category | What it does | How it ends |
|---|---|---|
| Broadcast write | seen by all targets; every target must *inspect* every broadcast, even if it then ignores it | Sr (any address) or STOP. A mode-entering CCC ends by that mode's rules |
| Direct read/write | may write and read the same target (e.g. write then read back to verify); may carry data with the CCC code too | STOP, or Sr + **7E** |
| Direct write | write only (mostly legacy v1.0 CCCs) | STOP, or Sr + 7E |
| Direct read | read only (mostly legacy v1.0 CCCs) | STOP, or Sr + 7E |

**Frame layout:**

```
Broadcast:  S/Sr 7E/W ACK  CCC/T  [Defining byte/T]  [Data/T …]   Sr… | P
Direct:     S/Sr 7E/W ACK  CCC/T  [Defining byte/T]
              Sr  Addr/RnW ACK  [Sub-command/T]  Data/T …       ← one block per target
              Sr  Addr/RnW ACK  …                               ← more targets (or groups)
            P   |   Sr 7E …                                      ← end of this direct CCC
```

| Field | Notes |
|---|---|
| S / Sr | a CCC starts with either |
| 7E / W / ACK | ACKed by all I3C targets |
| Command code / T | 8 bits + parity T-bit |
| Defining byte / T | per CCC: a selector or sub-command for the whole CCC. For a direct CCC it applies to **all following per-target segments** until a new CCC is sent. Optional for some CCCs, required for others |
| Sub-command byte / T | only some direct CCCs: comes **after** each target address and applies only to that segment. Not normally used with broadcasts |
| Data / T | per CCC. For direct GETs the target ends with T = 0 like any SDR read |
| End | STOP, or Sr + 7E |

### 4.3.7.2 Broadcast CCCs vs direct CCCs

| Code range | Meaning |
|---|---|
| 0x00–0x7F | broadcast |
| 0x80–0xFE | direct |
| 0xFF | reserved |

So **bit 7 of the code** tells a target immediately whether it's a broadcast or
whether it should wait for its address after an Sr.

#### 4.3.7.2.1 End of a CCC command

A CCC ends with:

- a **STOP** after the command or data;
- for a **broadcast**, an **Sr** with *any* address;
- for a **direct** CCC, an **Sr followed by 7E**, which may start a new CCC, or be
  followed by another Sr, or by STOP.

A mode-entering CCC ends by that mode's rules. The controller may even end a
direct CCC without addressing any target (unusual but legal). If the controller
cuts a CCC's data short, the target does its best: ignore it, or process the
partial data.

> **RTL note.** This is why a target must keep the *current direct CCC* across
> Repeated STARTs: `Sr + own address` inside a direct CCC means "your segment of
> this CCC", **not** a private transfer. Only `Sr + 7E` (or STOP) closes it. The
> reference target keeps `cur_ccc` / `ccc_active` in `i3c_tgt_ccc` and checks
> them in the header decision.

#### 4.3.7.2.2 Framing model for direct CCC commands

Command code, then one or more `Sr + address + data` blocks, then STOP or
`Sr + 7E`. One direct CCC can address several targets; some direct writes may
use a group address. Each addressed target ACKs or NACKs; for a read it returns
data with the normal SDR T-bit rules.

**Forward compatibility.** Future versions may add bytes to existing CCCs, so
**controllers and targets must ignore extra, unrecognised data bytes**.

**Target handling of unsupported direct CCCs.** The target **NACKs its own
address** in the direct framing and waits for STOP or Sr when:

- it doesn't support the command code;
- it supports the code but not the defining byte;
- its address (dynamic or group) comes with **W** for a CCC that is a GET/read;
- its dynamic address comes with **R** for a CCC that is a SET/write.

To the controller this NACK may look the same as the TE5 error behaviour
("illegally formatted CCC", B10), but it's a different thing.

> **RTL note.** The first reference target ACKed every direct *write* whatever
> the code. `test_unsupported_direct_ccc_nack_and_get_retry` now checks
> NACKs for an unsupported SET, the deprecated direct RSTDAA and a write sent
> for a GET code.

**Optional defining bytes.** Since I3C v1.1 / I3C Basic v1.1.1, some direct GETs
that had no defining byte may optionally take one (this doesn't apply to CCCs
whose defining byte is *required*):

- A target supporting this treats **defining byte 0 as "no defining byte"**.
- A target must remember both the code and the defining byte (if any), and
  answer correctly when its address comes after the Sr. Think of it as an 8-bit
  or a 16-bit command code.
- If it supports the CCC but not that defining byte, it NACKs its address. The
  controller must **not** infer from that NACK that a feature is missing, nor that
  the CCC itself is unsupported.
- The controller must work out which defining bytes a target supports from other
  advertised capabilities (usually a GET without defining byte), and must check
  that the target is v1.1+ at all. Sending a defining byte to a v1.0 target has
  undefined results.

#### 4.3.7.2.3 Retry model for direct GET CCC commands

A direct GET makes the target ready to answer immediately if its address comes,
while also allowing that it may not come. That's easy for data held in hardware
(GETBCR) and hard for answers produced by software. So I3C Basic mandates a
**single retry**:

1. A target that can't answer in time **NACKs its address**.
2. The controller sends **Sr + the same address** again. It may also stall the
   clock (F009, B21) between the NACK and the Sr to give extra time.
3. The target should then ACK and send the data.

Only **one** retry. A second NACK means: stop retrying that target. The retry
costs nothing unless a target actually needs it.

> **RTL note.** The reference controller implements this in `ADDR_ACK`: a
> NACKed GET jumps back to `RSTART` once (`get_retry`). On the wire this shows up
> as `… Sr A/R NACK | Sr A/R …`.

### 4.3.7.4 Direct CCCs and group addresses

A target with an assigned group address may ACK certain **direct SET/write**
CCCs sent to that group address, exactly as it would for its dynamic address.
If *no* member ACKs, the controller sees a NACK. **Direct GET/read CCCs must
never be sent to a group address, and targets must not ACK them.**

| Direct CCC | With a group address |
|---|---|
| ENEC, DISEC | may use as multicast (but IBIs themselves never come from a group address) |
| ENTAS0–3 | may use as multicast (activity state is device-wide) |
| SETMWL | may use as multicast (device-wide) |
| SETMRL | not recommended (you can't read from a group anyway) |
| SETDASA, SETNEWDA | **not supported** (address changes never go to a group) |
| SETBRGTGT, SETROUTE | not supported (no groups for bridges/routers) |
| SETXTIME | may use as multicast; check all members use the same timing-control mode first |
| ENDXFER | may use as multicast; confirm with a direct GET to each dynamic address |
| D2DXFER | not supported |
| RSTACT | limited, defined uses only; prefer dynamic addresses |
| SETGRPA | not supported (only to a dynamic address) |
| RSTGRPA | limited: one form disbands the whole group |
| MLANE | limited: only if every member supports separate multi-lane configurations |
| MIPI-reserved / vendor | not yet defined / vendor or standard decides |

Rules for using these:

- A target must not ACK a "not supported" CCC on a group address even if it
  supports it on its dynamic address.
- For "may use as multicast" CCCs, the meaning is identical on dynamic and group
  addresses. **The controller should confirm with the GET form to each dynamic
  address**, because a member that doesn't support the group form simply won't
  ACK, and the controller may not notice when others do.
- For multicast-capable CCCs whose definition only shows a direct SET form with
  "Target Addr", read that as allowing a group address there too.

## Check yourself

1. A target sees `7E/W ACK GETSTATUS/T Sr 7E/W ACK ENEC/T 01/T P`. Does it ever
   get to answer GETSTATUS? What closed the first CCC?
2. Why must the target remember the defining byte across the Sr in a direct
   CCC, and what goes wrong with a 1-bit "CCC pending" flag?
3. SETMWL is sent to a group address; one of three members doesn't support group
   CCCs. What does the controller see, and how does it find out?
