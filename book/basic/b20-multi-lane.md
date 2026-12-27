# B20 · Multi-lane (F006)

I3C Basic v1.2 §6.7. Adding SDA[1..3] to a two-wire bus without breaking anybody: lane
configurations, the device configuration rules (including groups and virtual targets),
the ML frame, HDR-BT codings 0, 3 and 7 with their **"sticky" state**, and every MLANE
sub-command.

## 6.7 F006: Multi-Lane

| Field | Value |
|---|---|
| Feature ID | F006 |
| Version | 1, last updated in I3C v1.2 |
| Incompatible with | none |
| In I3C Basic | **partly**: ML only for **HDR-BT** |

### 6.7.1 Scope and purpose (informative)

Implementing F006 means all *shall*s of §6.7.3, any *may*s, and (recommended) the
*should*s.

### 6.7.2 Technical overview (informative)

HDR modes already push two wires hard. **Multi-Lane (ML)** adds wires instead:
**SDA[1], SDA[2], SDA[3]**, with the normal SDA renamed **SDA[0]**. Benefits: higher
throughput, **lower energy per bit** (less time awake), and room for new features such as
extra integrity checks.

> Typical mix: a camera on **quad** lanes, an IMU on **dual**, a temperature sensor on
> plain SCL + SDA[0], all on one bus.

**The central design idea: all bus management stays on SCL + SDA[0].** START, address
arbitration, ENTHDR, CCCs, flow control, Exit: all unchanged. Non-ML devices never notice
the extra lanes. ML devices simply move **payload** over more wires inside an **ML
frame**, using a per-mode **ML frame format**:

- some formats keep the normal sequence and timing and just add traffic on SDA[1]
  (dual) or SDA[1..3] (quad);
- others change the sequence and timing.

**The trap:** a device that supports the mode but **isn't wired to the extra lanes, or
isn't configured to use them**, won't understand transfers that need them. That's why
**controllers shall configure every device that supports the mode to an
interoperable data transfer coding**, and why each ML-capable mode must define which
codings are interoperable.

ML for SDR, HDR-DDR and HDR-TSP is **not in Basic** (placeholders only in 6.7.3.3).

### 6.7.3 Technical specification

Setting up ML has two parts:

1. **configure and enable** devices with **MLANE** (6.7.3.1, 6.7.3.6);
2. the **ML frame format** used on the wire (6.7.3.3).

**ML devices default to SINGLE lane** (plain two-wire I3C), unless the system designer
chooses another default.

#### 6.7.3.1 ML device configuration

- Controllers **shall** use **MLANE** to set up ML. Per I3C mode, it sets or gets
  **{number of additional lanes, data transfer coding number}**.
- Controllers **shall** configure and enable ML devices **before** ML transfers, for each
  mode in which they'll use ML. A device may use any lane count it supports, per mode.
- The controller **shall** configure each device knowing its capabilities **and** what
  the other devices supporting that mode are doing, so the configurations are compatible.

**The controller's four Cs: capability, connectivity, coordination, configuration.**

1. Find the ML-capable targets (**GETCAPS format 1**, the ML bits; plus the HDR-mode bits
   for the mode in question).
2. **Test connectivity** of each to the extra lanes (**MLANE direct GET** in SDR, which
   drives the data on the extra lanes too, below).
3. Per mode, collect each target's **supported frame formats** (**MLANE 0xFF Get ML
   Capabilities**) and coordinate them across all targets of that mode.
4. Choose **interoperable codings**, then **MLANE SET** each target (or broadcast).

Other rules:

- A target has **one ML configuration per mode at a time**, tied to its **dynamic
  address**, except for multi-address devices (6.7.3.1.2) and group variants
  (6.7.3.1.1). The controller chooses the right defining byte (= mode) as the sub-command.
- The right configuration for a mode depends on the **other devices that support the same
  mode**. Pick one known to be interoperable. **Discover first (0xFF), then configure.**
- **Make sure an advertised-ML target is physically connected** to enough lanes before
  configuring it to use them.
- Once received, a configuration **stays until another MLANE is correctly received or a
  reset that includes ML configuration**.
- **Default: SINGLE lane (`000`), so the default MLANE data byte is 0x00.**

**Lane configurations** (MLANE data byte bits [2:0]):

| Value | Name | Extra data wires | Total wires | Lanes used |
|---|---|---|---|---|
| `000` | SINGLE | 0 | 2 | SCL, SDA[0] |
| `001` | DUAL | 1 | 3 | + SDA[1] |
| `011` | QUAD | 3 | 5 | + SDA[1..3] |
| others | reserved | | | |

(Note the encoding: the value is the number of *additional* lanes, so 2 and "3 total"
are never used.)

##### 6.7.3.1.1 ML devices with group addresses

An ML target may also support groups (**GETCAP2 bits 5:4**). It receives on its dynamic
address and every assigned group at the same time, in **SDR and in HDR writes**. The
controller must make sure **every member of a group can understand what's sent to the
group**: the same number of extra lanes and the same coding.

**Two variants**, reported by **MLANE 0x9B (Group ML Capabilities)**:

| Variant | Meaning |
|---|---|
| `00` | **one** ML configuration, used for the dynamic address **and** all groups |
| `01` | **a separate configuration per assigned group** |

- Which to implement is up to the implementer, but **`01` is strongly recommended** for
  mixed-lane groups (members with different lane counts).
- A **composite device with shared peripheral logic** (virtual targets, 6.7.3.1.2) that
  supports groups **shall** be variant `01`.
- **Never put targets of both variants in the same group.**
- **Variant `01` rules:**
  - it keeps a configuration for **each group assigned by SETGRPA**;
  - a newly assigned group starts with the **common configuration** for the mode. For
    HDR-BT that's the default, unless the device was moved to an **alternate coding**, in
    which case it's that coding's common format;
  - entering an alternate coding **rewrites existing group configurations** to the new
    common format (possibly a different lane count than set before);
  - groups assigned afterwards also use the new common format;
  - **MLANE 0x9C (Get Group Report)** always reports the true per-group status.
- **Configuring a group:** **MLANE direct SET to the group address** changes the
  configuration for that group in all variant-`01` members. **Only allowed if every member
  is variant `01` and supports the format**; the controller checks this before assigning
  members and before sending.
- Verify with **0x9C to each member's dynamic address**.
- **Reset:** MLANE **0x7F** resets all of a target's configurations, groups included, to
  the common default.
- Group configurations may use any format from 0xFF, as long as they're **mutually
  interoperable** within the mode. **A group may never use a coding that isn't
  interoperable with its dynamic address's current coding.**
- SET to a group **doesn't change the dynamic address's configuration**. The device picks
  the configuration **by the address in each transaction**.
- The variant is **global**: if `01`, it must be `01` in **every** mode where the device
  does ML.
- Variant-`01` devices **shall also accept MLANE as a broadcast SET** (changes the dynamic
  address and all groups, and possibly the common configuration for new groups) as well as
  direct SET to a group.
- **Variant `00`:** the dynamic address's configuration applies to all its groups. The
  controller may have to **reconfigure the other members**, or **keep switching** this
  target when alternating between direct and group transfers. Sometimes ML with extra lanes
  is simply **impossible** for that group.

##### 6.7.3.1.2 ML devices with multiple dynamic addresses

A **virtual target** (BCR[4] = 1) that **shares peripheral logic** with others in a
composite device (RSTACT 0x04/0x84 identify the siblings, B9) **shall** keep a **separate ML
configuration per dynamic address**.

- The controller should first find such devices with **GETCAPS format 2 / VTCAPS** and
  group the addresses with **RSTACT 0x04 and 0x84**.
- **MLANE direct SET/GET to one virtual target affects only that one**, *except* when it
  moves the device to a coding that isn't interoperable with the default or current coding
  (alternate codings, 6.7.3.3, which affect the **whole** device).
- With groups too, the 6.7.3.1.1 rules also apply.
- They **shall** support **MLANE broadcast SET** (changes all addresses and groups, may set
  the common configuration for new groups, and for HDR may change the common coding used for
  7E-addressed CCC flow elements).
- All virtual targets **should return the same 0xFF capabilities**. In an alternate coding
  the device may **filter** 0xFF to the formats valid within that coding.
- **Direct 0x7F resets only the addressed virtual target**, and must never create an
  inconsistent mix of non-interoperable codings (mode-specific rules decide in that case).
  Otherwise it returns that one address to the default coding and single lane.
- **Broadcast 0x7F** resets **all** of them to default coding and single lane.

#### 6.7.3.2 The ML frame

- The controller **shall** configure ML devices with MLANE **before** ML transfers, and
  should **read back** (direct GET) each device's configuration for every mode it'll use.
- Configurations last until another valid MLANE SET for that mode, or **0x7F Reset ML**
  (direct for one device, broadcast for all).

**Frame structure.** The frame starts with the ordinary rules (START, arbitration, ENTHDR,
all single-lane). Inside it, configured ML devices **automatically** use their lanes and
coding. Exit follows the ordinary rules.

**Generic HDR ML elements:**

| Element | HDR-BT equivalent | Notes |
|---|---|---|
| **HDR-x Header Element** | Header Block | addressing (dynamic or group); **must be understood by every device supporting the mode** |
| **HDR-x Data Element** | Data Block | data on the configured lanes and coding |
| **HDR-x Termination Element** | CRC Block | end of transfer |

The generic flow (Fig. 154):

1. START, 7E/W, ENTHDRx: SDR on SCL + SDA[0].
2. **Header element** from the controller. Every device supporting the mode must
   understand it, so anything on the extra lanes must be either **optional** (for devices
   not listening) or **all devices must be ML-configured** for a coding that carries
   header data on them.
3. **Data elements** on the configured lanes and coding: written by the controller and
   received by the addressed target or group (configured identically), or read from the
   target using the coding the controller knows for it.
4. **Termination element**, per the mode's rules, usually from the data sender (then a
   turnaround if the mode needs one).
5. **Restart** on SCL + SDA[0] → everyone watches for the next header (back to step 2).
6. **Exit** on SCL + SDA[0] → back to SDR.

Each ML-capable HDR mode **shall** define codings so that **headers are understood by all
devices**. The controller must make sure everyone is configured to understand them.
Two strategies:

- **Compatibility mode:** headers use only SDA[0], and extra-lane data is "optional",
  so mixed lane counts coexist.
- **Alternate mode:** when **every** device is ML-configured, headers may use the extra lanes
  too, for efficiency. Each mode defining such codings must specify their use and
  interoperability.

#### 6.7.3.3 ML Frame Formats

| Mode | Defining byte | Data byte | Coding | Extra lanes | Name |
|---|---|---|---|---|---|
| HDR-BT | 0x23 | 0x00 | 0 | 0 | HDR-BT (1-lane) |
| HDR-BT | 0x23 | **0x01** | 0 | 1 | DUAL, compatible |
| HDR-BT | 0x23 | **0x19** | 3 | 1 | DUAL, alternate |
| HDR-BT | 0x23 | **0x03** | 0 | 3 | QUAD, compatible |
| HDR-BT | 0x23 | **0x1B** | 3 | 3 | QUAD, alternate (headers on 2 lanes) |
| HDR-BT | 0x23 | **0x3B** | 7 | 3 | QUAD, alternate (headers on 4 lanes) |

**Data byte = {coding[4:0], lanes[2:0]}**, e.g. 0x19 = {3, 1}.

The full spec adds SDR-ML, HDR-DDR-ML and HDR-TSP-ML dual and quad codings (not in Basic).

#### 6.7.3.4 (Unused heading)

Kept so the numbering matches the full specification.

#### 6.7.3.5 HDR Mode for Multi-Lane

**In Basic, HDR-BT is the only mode with ML.**

The problem: if targets that support HDR-BT differ in supported ML formats (lane counts, or
alternate codings), or are configured with non-interoperable formats, some of them **won't
understand common CCC flow elements**. So:

- **Before changing the format of common CCC flow elements**, the controller must make sure
  every target supports, and is configured for, mutually interoperable formats.
- Every HDR mode has a **1-lane compatibility mode** supported by all ML targets by default
  and by single-wire targets. For maximum compatibility, **send common CCC flow elements
  (all CCC header blocks, and broadcast CCC data blocks) 1-lane compatible**.
- With some targets configured for wider formats, the controller **must** use compatibility
  formatting for common elements, **and those targets shall receive common elements that
  way**. But **per-target elements** (data blocks in direct-CCC read and write segments)
  **use that target's configured format**.
- Alternatively, configure **all** targets for an **alternate-mode coding** (possibly
  deliberately incompatible with compatibility mode) to speed up CCC flows. Only if every
  target supports it; then the alternate rules apply.
- The controller **shall** follow these rules and complete the configuration. **Targets
  shall understand Indicator and Selector blocks in the configured common format** even if
  their normal transfers use something else.
- **Using MLANE SET inside HDR is risky:** it changes the format a target expects for the
  very next data block, and the format it answers in. A mismatch means errors and recovery.
  You may have to send **MLANE 0x7F**; if the target doesn't answer that in HDR, **exit
  HDR**. **Strongly recommended: don't use the direct SET forms of MLANE inside HDR**
  unless you can detect and fix every possible error.

##### 6.7.3.5.1 (Unused heading)

Kept for numbering sync.

##### 6.7.3.5.2 (Unused heading)

Kept for numbering sync.

##### 6.7.3.5.3 HDR-BT Based ML Frame Formats

- **The MLANE defining byte for HDR-BT is 0x23** (the same value as ENTHDR3).
- Several codings exist under 0x23: the **default Coding 0 (compatible)**, plus
  **alternate-mode** codings that put **headers and common CCC elements on extra lanes**.

| Coding | Data byte | Headers and common CCC elements | Per-target data and CRC |
|---|---|---|---|
| **0** (compatible, default) | 0x00 / 0x01 / 0x03 | **1-lane** | 1, 2 or 4 lanes per target |
| **3** (alternate) | 0x19 / 0x1B | **2-lane** | 2 or 4 lanes per target |
| **7** (alternate) | 0x3B | **4-lane** | 4 lanes only |

- **Alternate codings shall not be used unless all HDR-BT targets are ML-capable and
  configured for an interoperable coding.**
- Switching a target to an alternate coding **changes how it parses headers**, and so its
  ability to match its address (including groups and virtual targets).
- Selecting an alternate coding means **every** header and common CCC element changes
  format. A target that isn't configured for it misses most blocks and may cause errors.

Frame sketches (header / data block / CRC block, in SCL clocks):

| Coding / target | Header | Data block | CRC block |
|---|---|---|---|
| Coding 0, single-lane target | 28 | 132 | 24 |
| Coding 0, dual target | 28 | 66 | 12 |
| Coding 0, quad target | 28 | 33 | 6 |
| Coding 3, dual target | 14 | 66 | 12 |
| Coding 3, quad target | 14 | 33 | 6 |
| Coding 7, quad target | 7 | 33 | 6 |

With Coding 3 no single-lane HDR-BT targets are supported. With Coding 7 no single- or
dual-lane ones are.

###### 6.7.3.5.3.1 HDR-BT Codings and Interoperability for CCCs

| Coding | Header + common CCC elements | Data + CRC (per-target elements) | Interoperable with |
|---|---|---|---|
| **0** SINGLE (compatible) | 1-lane: Tables 87/90 | 1-lane, 2-lane ML (Tables 88/91) or 4-lane ML (89/92), per target | **everyone**, including non-ML HDR-BT targets |
| **3** DUAL (alternate) | 2-lane ML | 2-lane or 4-lane, per target | only targets with **≥1 extra lane** configured for Coding 3 |
| **7** QUAD (alternate) | 4-lane ML | 4-lane only | only targets with **3 extra lanes** configured for Coding 7 |

Every supported format says which coding it belongs to; that sets its interoperability on
a mixed bus.

Configuring the bus for an alternate coding: send **MLANE direct SET 0x23 to each target**
or **MLANE broadcast 0x23**. **The controller shall not** move any target to an alternate
coding unless every other HDR-BT target can interoperate and be configured for a format in
the same coding.

**The sticky state.** The first time an alternate-capable target accepts a 0x23 SET that
selects a coding **not interoperable with Coding 0**, the whole device's HDR-BT
configuration changes: its **header parsing** for every later transfer, and its acceptance
rules for MLANE. This is the **sticky** state:

| In state | Received | Result |
|---|---|---|
| Coding 0 | **direct** SET 0x23 with an alternate format | accepted → **sticky** |
| any | **broadcast** SET 0x23 with any valid format | **always accepted** (sticky check bypassed) |
| sticky | **direct** SET 0x23 with a format **not interoperable** with the current alternate coding | **rejected** |
| sticky | direct SET 0x23 within the same coding | accepted |
| sticky | **broadcast** 0x23 data 0x00, or **broadcast 0x7F** | leaves sticky → Coding 0, single lane |
| sticky | **direct** 0x7F or direct 0x23 data 0x00 | **not** a way out of sticky |

In other words, **only broadcasts can change coding family once sticky.** That prevents one
stray direct CCC from leaving a single target unable to parse headers.

**Multi-address devices:**

- Entering sticky affects **every address** in the device (the shared header parser), and
  later direct SETs to any address must stay within the first alternate coding.
- **Variant-`01` groups:** on entering sticky, **all assigned groups switch to the coding's
  common format**, and so do groups assigned later. The device restricts later direct SETs
  so a group can't get a coding that isn't interoperable with the dynamic address(es). A
  **direct SET to a group never enters or leaves sticky** and never changes a dynamic
  address's configuration; it's accepted only if interoperable with the associated dynamic
  address.
- **Virtual targets:** the **first** alternate direct SET to any one address also moves the
  other addresses to that coding's common format (the controller should then send matching
  SETs to them). A broadcast acts like accepted SETs to all addresses. Only valid,
  supported data bytes take effect. Later direct SETs must stay in the same coding.
- Both kinds of device: both rule sets apply.

**Hot-Join danger:** once the bus is in an alternate coding, a **new or re-awoken target**
(lost configuration) whose capabilities aren't known yet may not parse headers. The
controller may have to **stop all HDR-BT transfers** until it has worked that device out.

**Leaving wider formats:**

- Coding 0 dual or quad → back to 1-lane: MLANE 0x23 data 0x00 (broadcast or direct), or
  0x7F (broadcast or direct).
- Alternate coding → back to Coding 0: **only broadcast** 0x23/0x00 or **broadcast 0x7F**.
- Leaving sticky, or changing alternate coding by broadcast, reconfigures **all addresses
  at once**.

The state diagram (Fig. 158): Coding 0 {0x00, 0x01, 0x03} → (enter sticky) → Coding 3
{0x19, 0x1B} or Coding 7 {0x3B}. Moves within a coding are allowed by direct SET. Each
coding's **common configuration** (0x00, 0x19, 0x3B) is what new groups get.

**Mixed Coding 0 bus:** single-lane targets **shall ignore** data and CRC blocks of
transfers addressed to dual or quad targets (they may not even be the length they'd expect)
and **wait for the Restart** before parsing the next header.

**Address matching for CCCs:**

- single-address target: its dynamic address's configuration decides how it matches its
  own address **and 7E** for common elements;
- multi-address target: all its addresses' configurations must be interoperable, so it can
  match 7E consistently.

**Coding 0 details:** headers (and common CCC elements) on SDA[0] (Tables 87/90). Generic
data and CRC in the target's configured format (1-lane if not ML). After a direct-CCC
selector, data and CRC use the addressed target's format. All Coding-0 formats are mutually
interoperable for common elements.

**Coding 3 details:** headers and common elements on **SDA[1:0]** (Tables 88/91; Figs.
138/141/145). Generic data and CRC use the target's dual or quad format. Targets that
aren't in Coding 3, or aren't ML-capable, won't parse these headers. **The controller shall
not use single-lane formats for any block in Coding 3.** Entering Coding 3 makes the
device sticky; via direct SET only from Coding 0. **The controller shall not** enable
Coding 3 on any target unless all can interoperate, and shall not send dual- or quad-headed
transfers unless all HDR-BT targets are in Coding 3.

**Coding 7 details:** **everything** on SDA[3:0] in quad format (Tables 89/92): headers,
data, CRC, CCC flows. Not interoperable with anything else. **No single or dual formats
ever.** The same sticky and enabling rules as Coding 3.

###### 6.7.3.5.3.2 HDR-BT DUAL Coding

- **Coding 0 dual: data byte 0x01** = {0, 1}. Generic-transfer blocks (except headers) and
  per-target CCC elements on **SDA[1:0]** in dual packing (Tables 88/91). Targets not in dual
  Coding 0 may ignore blocks not addressed to them and wait for the Restart.
- **Coding 3 dual (alternate): data byte 0x19** = {3, 1}. Data blocks on SDA[1:0] as above;
  headers and all core CCC elements also dual. With a mix of 2- and 4-lane targets all in
  Coding 3, dual targets **shall ignore** blocks addressed to quad targets. Others may ignore
  blocks not addressed to them and wait for the Restart.

###### 6.7.3.5.3.3 HDR-BT QUAD Coding

- **Coding 0 quad: data byte 0x03** = {0, 3}. Generic data (except headers) and per-target
  CCC elements on **SDA[3:0]** in quad packing (Tables 89/92).
- **Coding 3 quad: 0x1B** = {3, 3}. Data in quad packing; **headers and core CCC elements in
  dual**. Quad targets ignore blocks meant for dual Coding-3 targets.
- **Coding 7 quad: 0x3B** = {7, 3}. **Everything quad.** Not interoperable with any other
  coding or with targets that have fewer than 3 extra lanes: **never use it where it could
  cause errors.**

#### 6.7.3.6 Multi-Lane Data Transfer Control (MLANE)

| CCC | Broadcast | Direct | Support |
|---|---|---|---|
| MLANE | **0x2D** | **0x9D** | conditional (ML-capable devices) |

- **Broadcast:** `7E/W · 0x2D · DB · [data]`.
- **Direct:** `7E/W · 0x9D · DB · Sr · addr/RnW · [data]`, repeatable.
- The **defining byte** is a GET, SET or SET/GET sub-command. Many SET forms carry data
  bytes.
- **SDR connectivity test:** a **direct GET in SDR** makes the target drive the data byte
  (and T-bits) **on the extra lanes as well** (SDA[1], or SDA[1..3] for quad), so the
  controller can see whether those wires are really connected. In Basic this applies to DB
  **0x23** only.
- **Inside HDR**, a direct GET MLANE answers in that mode's framing (B15).

**Sub-commands:**

| DB | Name | Kind | Data | Meaning |
|---|---|---|---|---|
| **0xFF** | Get ML Capabilities | direct GET | **byte pairs** {mode id, format} for every supported format in every ML mode | mode ids: 0x00 SDR, 0x20 HDR-DDR, 0x21 HDR-TSP (all not in Basic), **0x23 HDR-BT**. Format byte = {coding[4:0], lanes[2:0]}. Spec example (HDR-DDR, codings 1 and 2, quad): `20 0B 20 13`. |
| **0x7F** | Reset ML | broadcast or direct SET | none | everyone (or the addressed target) returns to two-wire with the default coding, **including separate group configurations**. Useful **before handing off to a secondary that isn't wired to the extra lanes.** |
| 0x00 / 0x20 / 0x21 | SDR-ML / HDR-DDR-ML / HDR-TSP-ML | | | not in Basic |
| **0x23** | HDR-BT frame format | SET/GET | 1 byte {coding, lanes} | **direct SET to a dynamic address:** use this format for that address. **Direct SET to a group:** use it for that group only; dynamic addresses unchanged. **Broadcast SET:** if the mode is supported, use it for all addresses and groups. **Direct GET:** return the format for *that* dynamic address. Only **valid and supported** formats (per 0xFF) are accepted. Group-capable targets must also support 0x9B; variant-`01` ones 0x9C. |
| **0x9B** | Group ML Capabilities | direct GET (optional) | 1 byte: [1:0] variant (`00` single, `01` separate), [5:2] number of groups currently assigned (0–15), [7:6] reserved | required if the target does groups in any ML mode; otherwise it **NACKs** |
| **0x9C** | Get Group ML Report | direct GET (optional) | 1 byte = number of separate group configurations supported, then a 3-byte tuple per configuration: {group address or 0x00 if unused, mode id, format} | required if the target does groups with ML. A target without separate group configurations may return 0x00 or NACK. Valid tuples come **before** empty ones, and the first two bytes are unique per tuple. A target may stop after one all-zero tuple. |
| others | reserved | | | |

**Spec example for 0x9C:** a target supporting 4 groups, ML in HDR-DDR, assigned to 0x71,
0x72 and 0x74 returns 13 bytes: `04 · 71 20 00 · 72 20 09 · 74 20 13 · 00 00 00` (1-lane;
dual Coding 1; quad Coding 2; empty).

A Basic controller that receives formats for modes it doesn't support (a full-I3C target's
0xFF report) **shall ignore** them and never use those sub-commands.

##### 6.7.3.6.1 Direct SET sub-commands sent to a dynamic address

- The target ACKs, **stores** the data byte as its configuration for that mode, and returns
  **the same byte** on a later direct GET with the same sub-command (unless mode rules
  say otherwise).
- It changes only on **Reset ML** or another defined mode-specific action.
- The stored configuration is used for transfers to this dynamic address **and to 7E** (for
  HDR CCC flows) until reset or changed.
- **Virtual targets:** each address is stored independently, with full SET/GET semantics,
  except where mode-specific rules (alternate codings) create exceptions. The controller
  should find out whether a device has shared-logic virtual targets before configuring it.

##### 6.7.3.6.2 Direct SET sub-commands sent to a group address

- **Variant `01`:** ACK direct SET 0x23 to an **assigned** group. Store it for that group only,
  and use it for HDR writes to the group and for HDR direct SET CCCs to the group (B15
  §6.1.3.5). **Don't ACK groups you're not assigned to.**
- **Variant `00`:** **don't ACK** direct SET 0x23 to a group. Group transfers use the dynamic
  address's configuration.
- **No group support:** ACK 0x23 only at your dynamic address.

##### 6.7.3.6.3 Broadcast SET sub-commands

- **Every target ACKs** the broadcast (it's 7E), but only targets that support MLANE **and**
  the mode in the DB act on it.
- If the format is valid for the target: store it for **all its dynamic addresses** (virtual
  targets) **and all groups**.
- If it's invalid, or the mode is unsupported: **change nothing**.
- The controller **can't tell** who applied it, so it **should follow up with direct GETs**
  to every address known to support the mode. It's the controller's job to resolve any
  mismatch: reconfigure to interoperable formats, or recover with **0x7F**.

> **Configuration flow in one picture:**
> GETCAPS → (ML-capable?) → MLANE GET 0x23 in SDR (lane connectivity) → MLANE 0xFF
> (formats) → 0x9B/0x9C (groups) → choose a coding per mode → MLANE SET (direct or
> broadcast) → **direct GET read-back of every target** → start ML transfers. Before a
> handoff to a non-ML secondary: **broadcast 0x7F**.

## Check yourself

1. Why does the MLANE GET in SDR drive the data on the extra lanes as well? What failure
   does that catch that 0xFF can't?
2. A bus has three HDR-BT targets: A (quad), B (dual), C (single). Which codings can you
   use, and how many SCL clocks does a header take?
3. A target is in Coding 3 (sticky). The controller sends a *direct* MLANE 0x23 with data
   0x00. What happens, and how should the controller have done it?
4. Why must variant-`00` and variant-`01` targets never share a group?
