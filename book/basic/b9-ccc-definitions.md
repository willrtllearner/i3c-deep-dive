# B9 · CCC definitions

I3C Basic v1.2 §4.3.7.3 and all its subsections. Every CCC an I3C Basic device
may see: code, whether support is required, the exact payload, and the
behaviour rules that are easy to get wrong.

## 4.3.7.3 CCC command definitions

**Support levels.** **R** = required for every controller and target.
**C** = conditionally required ("Required if …"). **O** = optional. **N** = not in
I3C Basic (full-I3C controllers must not expect it from an I3C Basic target).
Anything supported must behave exactly as specified. The framing columns say
whether a **defining byte (DB)** or **sub-command byte (SC)** is Required,
Optional or Not allowed.

| Code B / D | CCC | Support | DB | Purpose |
|---|---|---|---|---|
| 0x00 / 0x80 | ENEC | R | N | enable target events (default **on**) |
| 0x01 / 0x81 | DISEC | R | N | disable target events |
| 0x02 / 0x82 | ENTAS0 | C (if any other ENTASx) | N | activity state 0 (default) |
| 0x03–0x05 / 0x83–0x85 | ENTAS1–3 | O | N | activity states 1–3 |
| 0x06 | RSTDAA | R | N | forget dynamic address |
| 0x86 | RSTDAA direct | **deprecated** | N | v1.1 controllers must not use; v1.1 targets must NACK |
| 0x07 | ENTDAA | C (if no static address, or supports Hot-Join) | N | enter DAA |
| 0x08 | DEFTGTS | C (if secondary controllers exist) | N | device list for secondary controllers |
| 0x09 / 0x89 | SETMWL | R* | N | max write length |
| 0x0A / 0x8A | SETMRL | R* | N | max read length (+ IBI size) |
| 0x8B / 0x8C | GETMWL / GETMRL | R* | N | read them back |
| 0x0B | ENTTM | O | N | test mode |
| 0x0C | SETBUSCON | O | N | bus context |
| 0x12 / 0x92 | ENDXFER | C (if HDR-DDR, ternary flow control or monitoring termination) | **R** | HDR transfer-ending set-up |
| 0x1F | (dummy) | C (if CCC flows in HDR) | – | marks the end of a CCC inside HDR framing (B15) |
| 0x20 | ENTHDR0 | C (if HDR-DDR) | N | enter HDR-DDR |
| 0x21, 0x22 | ENTHDR1/2 | N | N | HDR-TSP/TSL (not in Basic) |
| 0x23 | ENTHDR3 | C (if HDR-BT) | N | enter HDR-BT |
| 0x24–0x27 | ENTHDR4–7 | N | N | future HDR modes |
| 0x28 / 0x98 | SETXTIME | C (if timing control) | N | SC **R** |
| 0x99 | GETXTIME | C (if timing control) | N | timing info |
| 0x29 | SETAASA | O | N | static address becomes dynamic |
| 0x2A / 0x9A | **RSTACT** | **R** | **R** | target reset action / timing |
| 0x2B | DEFGRPA | C (secondary controller with groups) | N | group list |
| 0x2C / 0x9C | RSTGRPA | C (if groups) | N | reset group addresses |
| 0x2D / 0x9D | MLANE | C (if multi-lane) | R | multi-lane control |
| 0x87 | SETDASA | O | N | static → dynamic, one target |
| 0x88 | SETNEWDA | C (if ENTDAA supported) | N | change dynamic address |
| 0x8D, 0x8E, 0x8F | GETPID, GETBCR, GETDCR | C (if ENTDAA supported) | N | identity |
| 0x90 | GETSTATUS | **R** | O | status |
| 0x91 | GETACCCR | C (if secondary controllers) | N | accept controller role |
| 0x93 | SETBRGTGT | O | N | bridge endpoints |
| 0x94 | GETMXDS | C (if BCR[0] = 1) | O | max data speed |
| 0x95 | GETCAPS | C (HDR-capable v1.0 targets; all v1.1+ targets) | O | capabilities |
| 0x96 | SETROUTE | O | N | routing devices |
| 0x97 | D2DXFER | N | R (SC O) | not in Basic |
| 0x9B | SETGRPA | C (if groups) | N | assign group address |

Note (R*): SETMWL/GETMWL/SETMRL/GETMRL are required only for targets with a *variable*
length limit that can exceed 16 bytes (see 4.3.7.3.5/6 for the exact rules).

Reserved ranges: 0x0D–0x11, 0x13–0x1E, 0x2E–0x48 and 0x9E–0xBF (I3C WG);
0x49–0x4C / 0xC0–0xC3 (Camera WG); 0x4D–0x57 / 0xC4–0xD6 (other MIPI WGs);
0x58–0x5B / 0xD7–0xDA (Debug WG); 0x5C–0x60 / 0xDB–0xDF (RIO WG);
**0x61–0x7F / 0xE0–0xFE vendor or standards extensions**, whose meaning is
controlled by the bus context (SETBUSCON); 0xFF reserved.

> **Compliance note for the reference RTL.** RSTACT is **required** for every
> target. The reference target supports the required defining bytes 0x00 and 0x01
> (broadcast, direct SET, direct GET of the current action and of the peripheral
> reset time with DB 0x81) plus the Target Reset Pattern and default escalation
> (B11). It NACKs the optional 0x02 (whole target), 0x03 and 0x04. Tests:
> `test_rstact_*`, `test_target_reset_default_escalation`.

### 4.3.7.3.1 Enable/Disable Target Events Command (ENEC/DISEC)

Broadcast 0x00/0x01, direct 0x80/0x81, both **required**. One data byte, the
*events byte*:

| Bit | ENEC | DISEC |
|---|---|---|
| 0 | ENINT | DISINT: in-band interrupts |
| 1 | ENCR | DISCR: controller role requests |
| 3 | ENHJ | DISHJ: Hot-Join |
| 2, 4–7 | reserved | reserved |

A 1 enables (ENEC) or disables (DISEC) that event; 0 bits leave it unchanged.
**Defaults:** ENINT on for IBI-capable targets, ENCR on for CR-capable secondary
controllers, ENHJ on for Hot-Join-capable targets. (Hot-Join events are
asynchronous, so a controller that isn't ready broadcasts DISEC(DISHJ).)

### 4.3.7.3.2 Enter Activity State 0–3 (ENTAS0–ENTAS3)

Broadcast 0x02–0x05, direct 0x82–0x85. No data. A *hint* that the controller
will be quiet for at least 1 µs / 100 µs / 2 ms / 50 ms (B4). ENTAS0 is required
only if any other ENTASx is supported. The CCC places no requirements on the
target, but **every target must keep full I3C communication in every activity
state**.

### 4.3.7.3.3 Reset Dynamic Address Assignment (RSTDAA)

Broadcast 0x06, required, no data. Every device clears its dynamic address (and
all group addresses) and becomes ready for DAA, SETDASA or SETAASA, or to talk
I2C (with its spike filter still off). The direct form 0x86 is deprecated.

### 4.3.7.3.4 Enter Dynamic Address Assignment (ENTDAA)

Broadcast 0x07: start the DAA procedure (B5). Targets that already have an
address don't respond. Required unless the device has an I2C static address
(and doesn't Hot-Join). The frame stays in DAA mode until the STOP.

### 4.3.7.3.5 Set/Get Max Write Length (SETMWL/GETMWL)

SETMWL broadcast 0x09 / direct 0x89; GETMWL direct 0x8B. Two bytes, **MSB first**:
the maximum number of bytes per private write (or extended write CCC). It does
not affect broadcast CCCs, whose payloads are fixed.

- The target should define a minimum settable value.
- If SETMWL carries an unsupported value, the target **keeps the old value**, so
  GETMWL returns it.
- Required only if the target's write messages have a *variable* limit.

### 4.3.7.3.6 Set/Get Max Read Length (SETMRL/GETMRL)

SETMRL broadcast 0x0A / direct 0x8A; GETMRL direct 0x8C. Two bytes MSB-first max
read length, plus for **BCR[2] = 1** devices a third byte: **max IBI payload size,
where 0 = unlimited**. Minimum IBI payload is 1 byte, or 4–5 bytes if timing
control is used.

- Unsupported value: keep the old value.
- Required if (a) read messages have a variable limit **greater than 16 bytes**,
  or (b) the device has an IBI payload with **more than one byte** of private data
  (timing-control bytes not counted).

> **RTL note.** The reference target first keyed the third GETMRL byte on
> BCR[1] (IBI-capable). The spec keys it on BCR[2] (IBI payload). Fixed;
> `test_set_mwl_mrl_broadcast` checks a BCR[2] = 0 target returns two bytes.

### 4.3.7.3.7 Define List of Targets (DEFTGTS)

Broadcast 0x08 (formerly DEFSLVS). Only relevant to secondary controllers, which
must support it. Payload: `Count`, then 4 bytes per entry, **the Active
Controller first**:

| Byte | For a target | For a group | For the Active Controller entry |
|---|---|---|---|
| 0 | dynamic address << 1 (I2C device: 0) | group address << 1 | its dynamic address << 1 |
| 1 | DCR (or LVR for I2C; 0 if unknown) | **0xFF** (marks a group) | its DCR |
| 2 | BCR (0 if unknown) | reserved | its BCR |
| 3 | static address << 1 (0 if none) | reserved | **7E << 1** |

Rules: send it only if a secondary controller is present; send it after every
Hot-Join (after its DAA) and whenever any dynamic or group address changes. Group
membership details travel in DEFGRPA.

### 4.3.7.3.8 Enter Test Mode (ENTTM)

Broadcast 0x0B, optional. One byte: **0x00 exit test mode**, **0x01 vendor test
mode** (devices then present a random 32-bit value in their PID during DAA),
0x02–0xFF reserved.

### 4.3.7.3.9 Enter HDR Mode 0–7 (ENTHDR0–ENTHDR7)

Broadcast 0x20–0x27, no data. The bus switches to that HDR mode right after the
CCC. Only **ENTHDR0 (HDR-DDR)** and **ENTHDR3 (HDR-BT)** exist in I3C Basic; 1/2 are
ternary (full I3C only), 4–7 future. Every target must *recognise* all of them
and then watch for the HDR Exit Pattern (B12).

### 4.3.7.3.10 Set Dynamic Address from Static Address (SETDASA)

Direct 0x87, optional, but a target supporting it **must have an I2C static
address**. The unusual part: **the target is addressed by its static address**.
Payload: `dynamic address << 1`.

- Use it *before* ENTDAA (every unaddressed target answers ENTDAA).
- A target that already has a dynamic address must **NACK** SETDASA and ignore it.
  Only SETNEWDA and RSTDAA change an existing address.
- It's an optimisation that needs prior knowledge of the device. A target with
  SETDASA but no ENTDAA can't be relied on on a generic bus and can't Hot-Join.

#### 4.3.7.3.10.1 SETDASA minimal bus point-to-point communication

For a *minimal bus* (one controller, possibly reduced-function, and one target,
or several receive-only targets): SETDASA to static address **7'h01**, assigning
dynamic address **7'h01**.

- Targets should support it unless that would make them unusable on minimal
  buses. A supporting target matches static 7'h01 and accepts 7'h01, and may
  behave differently afterwards.
- A controller may use it only on a bus with exactly one controller and either
  one target that supports this form, or targets that **never IBI and are never
  read** (in effect, a broadcast to all of them).

### 4.3.7.3.11 Set New Dynamic Address (SETNEWDA)

Direct 0x88. Payload `new dynamic address << 1`. After accepting, the target
answers only the new address.

- Only changes an *existing* address (assigned by ENTDAA, SETDASA or SETAASA).
- Required if the target supports ENTDAA (v1.0 required it everywhere; since
  v1.1.1 it's optional for static-address targets without ENTDAA). A target
  without SETNEWDA must NACK it.
- Typical reason to use it: **re-prioritise IBIs** by moving a device to a lower
  address.

### 4.3.7.3.12 Get Provisioned ID (GETPID)

Direct 0x8D: 6 bytes, MSB first (byte 5 … byte 0). Required with ENTDAA,
otherwise optional.

### 4.3.7.3.13 Get Bus Characteristics Register (GETBCR)

Direct 0x8E: 1 byte, MSb first. Required with ENTDAA.

### 4.3.7.3.14 Get Device Characteristics Register (GETDCR)

Direct 0x8F: 1 byte. Required with ENTDAA.

### 4.3.7.3.15 Get Device Status (GETSTATUS)

Direct 0x90, **required**. Format 1 returns two bytes, MSB first:

| Bits | Field | Meaning |
|---|---|---|
| 15:8 | vendor | vendor-specific |
| 7:6 | activity mode | for a **secondary controller**: `11` = can't take part in handoff preparation now; any other value = may be ready. For other targets: private contract |
| 5 | protocol error | a protocol error was detected since the last status read; **self-clears when a status read completes** |
| 4 | reserved | |
| 3:0 | pending interrupt | number of the highest-priority pending interrupt (0 = none). Readable **even while IBIs are disabled** with DISEC |

Because every target must answer GETSTATUS even when busy (B3), it is also the
"are you still there?" probe used to detect departed devices (B6).

> **RTL note.** The reference target first put the protocol-error flag at bit 4
> and the system test caught it. Bit 5 matches both the spec and Linux
> `I3C_CCC_STATUS_PROTOCOL_ERROR`.

#### 4.3.7.3.15.1 GETSTATUS format 2

Optional: GETSTATUS **with a defining byte**, returning a byte count that
depends on the byte. Supported if **GETCAP3 bit 4 = 1** (GETCAPS without DB).
Unsupported defining byte → NACK. Not ready → NACK, controller retries once
(4.3.7.2.3). A NACK after the retry means "treat as zeros", not "definitely
absent".

| Defining byte | Name | Returns |
|---|---|---|
| 0x00 | TGTSTAT | same as format 1 |
| 0x91 | PRECR | secondary-controller status (next section) |
| 0xD7 | NASTAT | Debug-over-I3C network adaptor status |
| 0xD8 | SCMSTAT | Debug-over-I3C secure communications status |
| 0xE0–0xFE | vendor | |
| others | reserved | |

#### 4.3.7.3.15.2 Get secondary controller status (GETSTATUS format 2, defining byte PRECR)

For controller-capable devices that may sleep deeply or need time to re-sync,
recommended for any v1.1+ device with BCR[7:6] = `01`. Non-controller devices
NACK it. Two bytes:

| Bit | Field | Meaning |
|---|---|---|
| 15:8 | vendor | |
| 1 | Handoff Delay NACK | 1 = still processing DEFTGTS/DEFGRPA broadcasts: a GETACCCR now will be NACKed; poll again |
| 0 | Deep Sleep Detected | 1 = it slept and may have missed DEFTGTS/DEFGRPA: the Active Controller **must** re-broadcast them before GETACCCR |

The device advertises whether it needs this (resynchronisation or extra time) in
**GETCAPS(CRCAPS)**. It keeps reporting deep sleep until it has received at least
one DEFTGTS, and should then stay awake long enough not to undo the re-sync.

### 4.3.7.3.16 Get Accept Controller Role (GETACCCR)

Direct GET 0x91. Used to confirm a Controller Role Request, or to offer the role
unrequested. **Accept** = the secondary returns **its 7-bit dynamic address in
bits [7:1] and odd parity (PAR) in bit 0**; it must equal the address used.
**Decline** = NACK.

The role passes only if all three happen in order:

1. the Active Controller sends GETACCCR to the secondary;
2. the secondary answers with its correct address + PAR (a NACK or a wrong address
   cancels; the Active Controller may retry, or send Sr + 7E to cancel);
3. the Active Controller sends **STOP** and starts the handoff (B18). If it sends an
   Sr instead, the offer is cancelled.

Required for any controller that intends to hand over; all secondary
controllers should support it.

### 4.3.7.3.17 Set Bridge Targets (SETBRGTGT)

Direct 0x93, optional, only to known bridges. Payload: `Count`, then per bridged
endpoint: `dynamic address << 1` (I2C endpoint: 0) and a **16-bit ID** whose
meaning is a bridge/controller contract (e.g. upper nibble = bus type I2C/SPI/
UART/LIN, rest = port).

- Change a bridged target's address with a new SETBRGTGT, **not** SETNEWDA.
- Don't assume bridged targets have distinct PID/BCR/DCR, or that direct CCCs to
  one don't affect the others (SETMRL may hit them all).
- GETMXDS is recommended per bridged target.

### 4.3.7.3.18 Get Max Data Speed (GETMXDS)

Direct 0x94. **Required if BCR[0] = 1**, and the controller must use it then. A
device with **tSCO > 20 ns must set BCR[0]**; devices within 20 ns shouldn't set it
without another limitation, but should support the CCC anyway, because the real
read speed depends on tSCO plus line delay, capacitance, number of targets and
stubs.

- **Format 1:** 2 bytes `maxWr, maxRd`. **Format 2:** 5 bytes adding a 3-byte
  `maxRdTurn`. The byte count tells which.
- Read GETMXDS **slowly** (lower frequency or duty cycle) when BCR says limited,
  or when BCR is unknown (after SETDASA/SETAASA): or read GETBCR slowly first.

| maxWr bits | Field |
|---|---|
| 7:4 | max supported read and write frequency: 0 = < 1 MHz, 1–12 = 1–12 MHz, 13–15 reserved |
| 3 | 1 = supports defining bytes for GETMXDS |
| 2:0 | max sustained write data rate: 0 = fSCL max, 1 = 8, 2 = 6, 3 = 4, 4 = 2 MHz |

| maxRd bits | Field |
|---|---|
| 7 | reserved |
| 6 | if maxRdTurn ≠ 0: 1 = a STOP may split the write (index) and the read; 0 = STOP cancels the read, stay in one frame |
| 5:3 | **tSCO: 0 = ≤ 8 ns, 1 = ≤ 12 ns, 2 = ≤ 15 ns, 3 = ≤ 20 ns**, 4–6 reserved, 7 = by private agreement |
| 2:0 | max sustained read rate: 0 = fSCL max, 1 = 8, 2 = 6, 3 = 4, 4 = 2 MHz, 7 = use maxWr[7:4] |

**maxRdTurn:** 24-bit LSB-first maximum read turnaround in **µs** (up to ~16 s). If
it's more than a few µs, the target should allow a STOP between write and read.

> **Interop note.** Linux's `enum i3c_tsco` (8, 9, 10, 11, 12 ns) reflects an
> older encoding. Decode v1.2 targets with the 8/12/15/20 ns table above.

#### 4.3.7.3.18.1 GETMXDS format 3

GETMXDS **with a defining byte** (supported if maxWr bit 3 = 1). Unsupported → NACK;
not ready → single retry; NACK after retry → assume zeros.

| DB | Name | Returns |
|---|---|---|
| 0x00 | WRRDTURN | same as without DB |
| 0x91 | CRHDLY | handoff delay parameters (next section) |
| 0xE0–0xFE | vendor | |
| others | reserved | |

#### 4.3.7.3.18.2 Get controller handoff delay parameters (GETMXDS format 3, defining byte CRHDLY)

Recommended for every controller-capable device in target mode; **required** if it
uses non-default delays. Non-controllers NACK. Returns `CRHDLY1`:

| Bits | Field |
|---|---|
| 2 | 1 = the Active Controller should put the bus into the activity state in [1:0] before handing over |
| 1:0 | the activity state the device initially behaves with after becoming Active Controller, i.e. how long the old controller must wait before checking that the new one is driving the bus (before starting CE3 recovery, B10) |

### 4.3.7.3.19 Get Optional Feature Capabilities (GETCAPS)

Direct 0x95 (was GETHDRCAP in v1.0).

- **Format 1** (no DB): returns GETCAP1…GETCAP2/3/4 (the bit definitions are in
  B14, §5.4). **v1.1.1+ targets must return at least 2 bytes**; a v1.0 target may
  return only GETCAP1, and a v1.1.1+ controller must accept that.
- **Format 2** (with DB): variable length. The prose says support is shown by
  **GETCAP3 bit 4**, but the GETCAP3 table assigns that bit to GETSTATUS and bit 3
  to GETCAPS. See the inconsistency note in B14, and treat either bit as permission
  to try.

### 4.3.7.3.20 Set Route (SETROUTE)

Direct 0x96, optional, only to known routing devices. The target address is the
router's static or dynamic address. Payload: `Count`, then per route:
`dynamic address << 1` (the address used on the *other* bus), an 8-bit route ID
(implementation-specific, unique per endpoint) and an 8-bit **start transaction
count**. The controller must know the route IDs in advance (discovery registers
or prior knowledge). Only one controller may own a router's routes at a time; a
different controller must first negotiate bus ownership.

#### 4.3.7.3.20.1 Routing devices

A router connects independent I3C buses (each with its own address space) and
**relays** transactions, unlike a transparent bridge. So it must queue
transactions, ideally one queue per route, to meet each bus's timing. Routes may
be one-way (endpoint is only a target, inbound to the router) or two-way (endpoint
is target + secondary controller). Responses are queued and **tagged with a
per-route transaction count**, whose start value is configurable so a controller
can resynchronise after a change.

### 4.3.7.3.21 Set All Addresses to Static Address (SETAASA)

Broadcast 0x29, optional (supporting targets must have a static address). Every
target with a static address uses it as its dynamic address: the fastest
assignment. Targets that already have a dynamic address ignore it. Like SETDASA,
it's an optimisation needing prior knowledge; SETAASA-only targets can't be
relied on generically or Hot-Join.

### 4.3.7.3.22 Data Transfer Ending Procedure Control (ENDXFER)

Broadcast 0x12 / direct 0x92, **defining byte always present** (it is the
sub-command), sometimes followed by data.

| DB | Use |
|---|---|
| 0xF7 | HDR-DDR: SET/GET the early-termination parameters (B16, §6.2.3.4.4) |
| 0xAA | HDR-DDR: confirm the set-up and start using early termination (all devices, or the addressed ones) |
| 0x7F, 0x55 | ternary modes (not in Basic) |
| 0xFC | monitoring-device early termination (not in Basic) |
| others | reserved |

Required if the target supports HDR-DDR (or the non-Basic features above).

### 4.3.7.3.23 Target Reset Action (RSTACT)

Broadcast 0x2A, direct write 0x9A, direct read 0x9A. **Required.** Configures what
the *next* **Target Reset Pattern** (B11) will do, and lets the controller read
back reset recovery times. Always has a defining byte.

| DB | Action (SET) / value (GET) | Required? |
|---|---|---|
| 0x00 | no reset on the pattern (also clears the Virtual Target flag) | **required** |
| 0x01 | reset the I3C peripheral only | **required** |
| 0x02 | reset the whole target | optional, recommended |
| 0x03 | Debug Network Adaptor reset (peripheral not reset) | if Debug-over-I3C |
| 0x04 | Virtual Target Detect (direct only) | if a composite Virtual Target device |
| 0x05–0x3F | reserved | |
| 0x40–0x7F | vendor / external standards | |
| 0x81 | GET: time to reset peripheral (default 1 ms) | |
| 0x82 | GET: time to reset whole target (default 1 s) | |
| 0x83 | GET: time for Debug Network Adaptor (default 100 ms) | |
| 0x84 | GET: 1 if this is a Virtual Target supporting 0x04 | |
| 0x85–0xBF / 0xC0–0xFF | reserved / vendor timing for the matching action codes | |

- Direct GET with DB 0x00–0x7F returns the currently set action (or 0x80).
- Unsupported operation → NACK its address for that DB and its 0x8x read-back DBs;
  broadcast with an unsupported DB → ignore.
- If the read-back is NACKed but the operation is supported, assume **1 ms**
  (peripheral) / **1 s** (whole target).
- **The configured action is cleared at the next START** (not Sr). So RSTACT and
  the reset pattern must be sent back to back.

#### 4.3.7.3.23.1 Debug Network Adaptor reset

DB 0x03, for Debug-over-I3C targets (strongly recommended for them). Resets only
the debug network adaptors and attached debug functions, never the I3C peripheral
or its dynamic address. Non-supporting targets NACK the direct form and ignore
the broadcast.

#### 4.3.7.3.23.2 Virtual Target Detect

DB 0x04, direct only, **required** for composite devices reporting Virtual Targets
(BCR[4] = 1 and VTCAPS says multiple Virtual Targets share peripheral logic). It
configures no reset. A SET to one Virtual Target sets a flag in the shared logic;
a GET (0x84 path) on any linked Virtual Target returns 1 if any linked Virtual
Target was "SET" since the last clear (DB 0x00). That's how a controller
discovers which addresses belong to the same physical device. The flag must be
invisible to application logic, readable and clearable only through RSTACT, and
the shared logic must not forward 0x04/0x84 events to application queues.

#### 4.3.7.3.23.3 Return reset times

Read-back byte for DB 0x81–0x83 (and vendor 0xC0–0xFF):

| Bits | Meaning |
|---|---|
| 7 | unit: 0 = 10 ms, 1 = 1 s |
| 6:0 | count; 0 = 1 ms regardless of unit |
| 0xFF | beyond range or indeterminate: wait for an event (Hot-Join or a protocol IBI) or poll by private contract |

Examples: 0x01 = 10 ms, 0x7F = 1.27 s, 0x81 = 1 s, 0xFE = 126 s. Targets compliant
with v1.1.1 or older used legacy units (1 ms for 0x81 and 0x83, 1 s for 0x82):
check the target's version with GETCAPS before decoding. A target that resets in
under 1 ms either NACKs (meaning "default") or returns 0x00/0x80.

### 4.3.7.3.24 Set Group Address (SETGRPA)

Direct 0x9B, required for group-capable targets. Sent to the target's **dynamic**
address (never a group). Payload `group address << 1`. Repeat for more groups; a
target that has reached its maximum number of groups **NACKs**.

### 4.3.7.3.25 Reset Group Address (RSTGRPA)

Broadcast 0x2C / direct 0x9C, required for group-capable targets.

- Direct to a **target address**: remove that target from its group(s).
- Direct to a **group address**: disband that group.
- Broadcast: disband all groups.

### 4.3.7.3.26 Define List of Group Addresses (DEFGRPA)

Broadcast 0x2B, for group-capable secondary controllers (required if they support
group handoff). One DEFGRPA per group: `group address << 1`, a group descriptor
(same codes as DCR, e.g. 0 generic, 33 touch, 129 proximity), `Count`, then each
member's `dynamic address << 1`.

### 4.3.7.3.27 Set Bus Context (SETBUSCON)

Broadcast 0x0C, optional. One context byte telling targets which higher-level
protocol (or spec version) the bus uses, so they can enable special functions and
the meaning of vendor/standard CCC codes. Normally sent once at initialisation;
again after Hot-Join or target reset (anything that loses context). Targets react
only to values they know.

| Value | Meaning |
|---|---|
| 0 | reserved |
| 1–63 | spec version: bit 5 = editorial revision (0: v1.Y.0, 1: v1.Y.1+), bit 4 = family (0: I3C, 1: I3C Basic), bits 3:0 = minor version Y (1–15). E.g. I3C Basic v1.2.0 = `0_1_0010` = 0x12 |
| 64–127 | protocols of other MIPI working groups |
| 128–191 | other standards organisations (MIPI-assigned, public registry), e.g. JEDEC SPD |
| 192–255 | vendor custom |

**Layered contexts:** several SETBUSCONs may be sent: first the spec-version
context, then the protocol context; or a main protocol plus Debug. Example: the
JEDEC SPD context changes the DAA rules and defines its own vendor/standard CCCs.

## Check yourself

1. A secondary controller answers GETACCCR with its address but wrong PAR. What
   must the Active Controller do next?
2. The controller sends `RSTACT(0x02)` broadcast, then a STOP, then the Target
   Reset Pattern. Does the whole-target reset happen? Why not?
3. A target's tSCO is 18 ns. What does it put in BCR[0] and in maxRd[5:3]? What if
   it's 23 ns?
4. Decode GETSTATUS = `0x00 0x23`.
