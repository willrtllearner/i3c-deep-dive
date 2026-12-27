# B15 · HDR modes: the common rules

I3C Basic v1.2 §6 (intro) and §6.1. What every HDR mode shares: the Restart
Pattern, the generic CCC framing inside HDR (indicator / selector headers,
termination markers, end procedures), which CCCs are allowed, and exactly how the
bus moves from SDR into an HDR transfer.

## 6 Optional features

Section 6 holds every **optional feature** (OF), each in its own subsection with its
own version and change history. A device may implement none and still be a complete
I3C device. The OFs are **optional-normative**: choosing them is up to you, but if
you implement one it must follow §6 exactly. Each OF lists the other OFs it is
incompatible with.

| ID | Feature | In I3C Basic? | Chapter |
|---|---|---|---|
| F001 | HDR-DDR | yes | B16 |
| F002 | HDR ternary (TSP/TSL) | no | B17 |
| F003 | HDR-BT | yes | B17 |
| F004 | Secondary controller | yes | B18 |
| F005 | Timing control | partly | B19 |
| F006 | Multi-lane | partly | B20 |
| F007 | Monitoring device | early termination not in Basic | B21 |
| F008 | Device-to-device tunnelling | no | B21 |
| F009 | Controller clock stalling | yes | B21 |
| F010 | Alternative electrical specifications | yes | B21 |

## 6.1 HDR modes

Common flows and framing for the optional HDR modes.

### 6.1.1 Technical overview (informative)

HDR modes move more data per clock: **HDR-DDR** (B16) and **HDR-BT** (B17). Full I3C
adds the ternary modes HDR-TSP and HDR-TSL, which are not in Basic. The bus is
**always initialised and configured in SDR**, never in an HDR mode. The rules shared
by all HDR modes are here and in B12 (§4.3.10).

### 6.1.2 HDR Restart Pattern

The Restart Pattern lets the controller send **several messages inside one HDR
session** without dropping back to SDR in between. It's a subset of the Exit
Pattern:

- SDA starts high, SCL starts low (as for Exit);
- SDA toggles **4 times: fall, rise, fall, rise** (so only **2 falls**, versus the
  Exit Pattern's 4);
- the **next edge is SCL rising**. SDA may change together with that SCL rise, but
  SCL must rise;
- every transition at least **tDIG_H** apart.

After that validating SCL rise the bus stays in the same HDR mode. The controller
usually brings SCL low again, which starts the next HDR transfer (6.1.4.2).

**Who must detect it:** every target, but only **while in an HDR mode it supports**.
That's the key difference from the Exit Pattern, which *every* target detects in any
HDR mode or error state.

#### 6.1.2.1 HDR Restart and Exit Pattern Detector

Any target supporting at least one HDR mode must detect Restart. How is up to the
designer (logic or software). The spec's reference design extends the Exit detector
of B12:

- the same **shift chain clocked by ~SDA, asynchronously reset while SCL is high**,
  counting SDA falls (4 falls = Exit);
- a **"possible restart" flop clocked by SDA rising**: set only if exactly 2 falls
  have happened (chain bit 1 set, bit 2 clear);
- an **"is restart" flop clocked by SCL rising**: set if "possible restart" is set,
  meaning SCL rose after the 2nd SDA rise. If SDA falls at the same moment SCL rises,
  it doesn't matter: the possible-restart flop still holds its value;
- the restart logic is reset when the restart has been handled, or when not in HDR;
- it's enabled **only in a supported HDR mode**, not in error states (where only Exit
  is meaningful).

The reference RTL also notes a glitch-free XOR on SDA so it can use the system clock
during scan test.

> **RTL note.** Three different clocks in four flops: ~SDA, SDA and SCL, plus an
> asynchronous reset from SCL. That's why these detectors need careful CDC
> constraints, scan handling and reset-synchroniser design: the output pulses must
> be synchronised into your main domain. Simulation alone won't catch the
> metastability risk; run CDC and RDC tools on this block.

### 6.1.3 CCC framing in HDR modes

The controller may send CCCs **inside** an HDR mode it entered with ENTHDRx, both
broadcast and direct, with framing specific to each mode. Target support is
optional, per CCC and per mode. A target usually supports only a subset of the CCCs
it supports in SDR, possibly plus WG or vendor codes.

The controller must know which targets are active in this HDR mode, which are v1.1+,
and which accept CCCs in it:

- **v1.1.1 or older targets:** prior knowledge, or probe with a direct CCC and see if
  it's acknowledged (6.1.3.3);
- **v1.2+ targets:** read **GETCAP4** (B14): which HDR modes support CCCs.

Targets that don't support a CCC in that mode must get it again in another mode or
in SDR.

**CCCs allowed in HDR modes** (with advice):

| CCC | Note |
|---|---|
| ENEC / DISEC (B, D) | allowed but rarely useful: targets can only *request* things after the controller returns to SDR |
| ENTAS0 (B, D) | see 6.1.3.4 |
| DEFTGTS (B) | not recommended: address changes and Hot-Join can't happen in HDR anyway |
| SETMWL (B, D), GETMWL | fine |
| SETBUSCON, ENDXFER, RSTACT | not recommended in HDR |
| SETXTIME, GETXTIME, GETSTATUS, GETMXDS, GETCAPS, D2DXFER | no limitations |
| SETGRPA, RSTGRPA, DEFGRPA | allowed; group support in HDR varies by target |
| MLANE | SET forms not recommended; a supported direct GET answers using the active HDR framing (not the SDR "test mode") |
| GETBCR / GETDCR | not recommended (bus-initialisation stuff) |
| SETBRGTGT, SETROUTE | see 6.1.3.4 |

**Never in HDR**, each with the reason: **RSTDAA** and **SETNEWDA** (address changes
belong in SDR); **ENTDAA**, **SETAASA**, **SETDASA** (address assignment is SDR-only);
**ENTTM** (test mode is SDR-only); **ENTHDR0–7** (you can't jump from one HDR mode to
another: exit to SDR first); **GETPID** (belongs with DAA); **GETACCCR** (handoff is
SDR-only).

#### 6.1.3.1 Elements, framing and modality

Inside an HDR mode, CCC flows have their own framing, creating a **modality** like
SDR's "7E then CCC". The spec defines generic **flow elements** ("x" = the mode):

| Element | Variants / purpose |
|---|---|
| **HDR-x CCC Header Block** | type **Indicator** (contains 7E instead of a target address, plus the CCC code and optional defining byte: starts a CCC), or type **Selector** (contains a target address and read/write direction: starts a segment of a direct CCC) |
| **HDR-x Header Block** | addressed to 7E but *neither* indicator nor selector: **ends** the CCC modality |
| **HDR-x CCC Data Block** | data from the controller (broadcast, or direct write segment), or from the addressed target (direct read segment) |
| **HDR-x CCC Termination Marker** (TM) | optional, mode- and position-dependent: marks the end of a header or data message |

Every target that supports CCCs in a mode must understand the common elements, so it
can track the flow, know when the modality starts and ends, and see when it's
addressed. Only the write/read-segment data variants and some TM variants are
specific.

**Broadcast CCC:** Indicator header (CCC code, optional DB) → one or more data blocks
→ TM.

**Direct CCC:**

1. Indicator header (CCC code, optional DB), TM.
2. **HDR Restart Pattern**.
3. Selector header (target or group address, write or read) → ACK.
4. Write segment: controller data blocks (a sub-command byte, if the CCC has one, is
   the first data byte); zero-data writes send the minimum number of blocks the mode
   requires (maybe none). Read segment: the target takes the bus and sends data blocks;
   then the controller takes it back.
5. More segments, each started with a Restart and a new selector. **Inside a direct
   CCC the Restart Pattern plays the role of SDR's Repeated START.**
6. An end procedure.

Rules for both:

- If the indicator has an always-present defining-byte field, **DB 0x00 means "no
  defining byte"**.
- **Padding:** if the mode requires a minimum number of data blocks, or the message
  doesn't fill whole blocks, pad with **0x00**; receivers ignore the padding per the
  CCC definition.
- Targets **store the CCC code and DB** from the indicator and keep them until an end
  procedure, so they can answer when a later selector matches their address.

**Termination markers come in three forms:**

1. a **CRC block** (HDR-DDR: the CRC word; HDR-BT: the CRC block), which the receiver
   checks;
2. a **turnaround or handoff pattern**, giving the bus back to the controller;
3. **none**, under certain conditions.

A TM may double as an acknowledgement of the preceding element, or include the bus
turnaround. After it, the controller takes the bus back if needed and sends or
completes a Restart, or an end procedure. A TM is also required at the end of the
selector header block before any segment.

**End procedures.** A Restart alone does **not** end a CCC flow (it does end a normal
HDR read/write). The CCC modality ends only with an end procedure valid for the mode.
The recommended ones:

- **Restart + new Indicator header:** stay in CCC modality with a new CCC;
- **Restart + HDR-x Header Block** (addressed to 7E, neither indicator nor selector) +
  optional TM + Restart: modality ends, normal HDR transfers follow. This "end" header
  must be clearly distinguishable;
- the same but finishing with the **Exit Pattern**: back to SDR;
- simply the **Exit Pattern**.

When the framing needs an extra element that would normally carry a CCC, the
controller uses the dummy code **0x1F** (with dummy DB 0x00).

| Mode | Details | Begin broadcast | Begin direct | End procedures |
|---|---|---|---|---|
| HDR-DDR | §6.2.3.3.1 (B16) | Figure 111 | Figure 112 | Figure 113 |
| HDR-BT | §6.4.3.4 (B17) | Figure 134 | Figure 135 | Figure 136 |

#### 6.1.3.2 Broadcast address ACK

The indicator block is effectively a write to 7E. **Every target that supports CCCs in
that mode acknowledges it**, using that mode's flow control, even if it doesn't support
this particular CCC or DB. This is the HDR equivalent of "everyone ACKs 7E".

For direct CCCs, acknowledging means the target **commits to capture** the code and DB
("primed"), so it can make a fast ACK/NACK decision when a selector matches.

- One target failing to acknowledge equals a NACK of 7E for that target, but **must not
  block** the flow if others acknowledge. So the mode needs a flow-control method that
  works with several targets at once (e.g. passive NACK / active ACK). If it isn't
  enabled by default, the controller must enable it before sending CCCs in that mode.
- If **no** target acknowledges, the controller should start error recovery (e.g. exit
  HDR and resend the CCC in SDR).
- All supporting targets acknowledge **together**.

#### 6.1.3.3 Direct CCC ACK/NACK and retry

The selector says read or write. A target may use the mode's flow control to refuse a
read or decline a write at any point, like a NACK of its own address in SDR.

- Segments are optional and may come in any order, as the CCC defines. Some CCCs have no
  segments or no data. Several segments may address the same or different targets.
- **Direct GETs keep the SDR single-retry model:** a target not ready on the first
  attempt declines in the mode's way, the controller retries once, and the target
  should answer the second time. An unsupported CCC/DB is declined both times.
- For other direct CCCs, a refusal may just mean "unsupported"; the retry model doesn't
  necessarily apply.
- Group addresses may be used for direct writes/SETs, with the conditions of 6.1.3.5.

#### 6.1.3.4 Implications for device and bus configuration

Changing configuration from inside HDR is allowed with care:

- **Direct SET that changes configuration:** the target checks it after receiving *all*
  the data (signalled by the TM or mode-specific coding) and applies it immediately, at
  the end of that target's frame.
- **Broadcast that changes configuration:** every target checks after receiving all
  data and applies it immediately.
- Broadcasts that distribute bus information (DEFTGTS, DEFGRPA) **won't reach targets
  that don't support that HDR mode**. Use SDR unless the Active Controller has verified
  that every secondary controller supports the mode and these CCCs in it.
- Groups writing custom CCCs (MIPI WGs, other standards, vendors) should follow the same
  rules when their CCCs change configuration from HDR.

#### 6.1.3.5 Implications for group addressing

Group addresses may replace dynamic addresses in **selector** headers of **write**
segments, provided:

- the selector is a write (groups are never read);
- every member supports CCC flows in that HDR mode;
- all members ACK the group address; one member failing must not block the segment if
  another acknowledges (so a multi-target flow-control method must be enabled first).

**With multi-lane** (B20):

- every member of the group must use a compatible data transfer coding and the **same
  ML frame format** for that group address. The controller must verify this, and if
  needed fall back to a format all support, possibly 1-lane.
- A target supporting **separate ML configurations per group address** uses the address
  in the selector to pick the configuration (group or dynamic). A group's ML
  configuration is independent of the dynamic address's.
- A target **without** that support uses its single ML configuration for any matching
  address (dynamic, 7E or group). Assigning it to a group may force the controller to
  reconfigure other members.
- Common CCC elements (indicator headers, end procedures, anything to 7E) must always be
  sent in a form every target supporting the mode is configured to receive, i.e. each
  target's configuration for its dynamic address.

#### 6.1.3.6 Bus efficiency

Staying in HDR and sending CCCs there avoids the SDR round-trip, and CCC data benefits
from HDR rates and multi-lane. But **targets can't make IBI, CR or Hot-Join requests
while the bus is in HDR**, so the controller must exit to SDR from time to time to open a
request window.

> **Design note.** Budget the maximum HDR session length from the worst-case IBI
> latency your system tolerates. An "HDR forever" streaming design silently starves
> interrupts.

### 6.1.4 Transition to HDR mode transfer

The controller starts each HDR transfer by sending the mode's first structured element:
after entering the mode (first transfer) or after a Restart (later transfers). Exact SDA
vs SCL timing is mode-specific. The template for modes that use SCL as an edge clock
(like SDR): **the first bit starts at the next SCL rising edge**, and the controller
drives SDA while SCL is low, so targets sample on the rise.

#### 6.1.4.1 Entering the HDR mode after ENTHDRx CCC

After the ENTHDRx broadcast, the controller drives SDA **after the T-bit** (on or after
the falling edge of SCL pulse C9) to start the first element. **The bus switches from
SDR to HDR at the falling edge of C9.** ENTHDRx has no defining byte, so the switch
happens right after its T-bit. Targets must enable their Exit detector at this point
(B12).

#### 6.1.4.2 Next HDR mode transfer after HDR Restart Pattern

After the Restart Pattern's validating SCL pulse, the controller drives SCL low and then
sets up SDA for the first element of the next transfer, before the next SCL rise. The bus
stays in the same HDR mode throughout.

> **RTL note.** Target side, the safest way to build this is a single "bus mode"
> register (SDR / HDR-DDR / HDR-BT / HDR-ignore) that changes **only** at three
> events: the C9 fall of an ENTHDRx CCC (enter), the Exit Pattern + STOP (leave), and
> the Restart Pattern (stay, but re-arm the HDR framer). Every other block keys off that
> register.

## Check yourself

1. Why can't HDR-BT be entered directly from HDR-DDR? What would a target that
   supports only HDR-DDR do if it were allowed?
2. A direct GETSTATUS is sent in HDR-DDR to three targets. Draw the sequence of
   indicator, Restarts, selectors and data blocks.
3. During an HDR direct CCC, a target sees a Restart. How does it know whether the CCC
   modality has ended or a new segment is starting?
