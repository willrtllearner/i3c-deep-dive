# B14 · Assigned values

I3C Basic v1.2 §5. The MIPI-assigned code tables in one place: DCR, SETBUSCON
context, defining bytes of the core CCCs, the GETCAPS capability bits, and the
IBI Mandatory Data Byte. Several are also kept in public registries on the MIPI
website, which are newer than any printed spec. Check them for current values.

## 5 Assigned values

Five tables are maintained here: DCR byte, SETBUSCON context byte, defining bytes
for core CCCs, GETCAPS capability bits, and IBI MDB values.

### 5.1 DCR byte (Device Configuration Register)

Same register as B2 (§4.3.1.2.2): an 8-bit device-type code, 0 = generic device,
255 values for sensor or device types (accelerometer, gyroscope, composite devices,
…). The assignments live in MIPI's public DCR registry, which includes pending
values. The same codes are reused as the *group descriptor* in DEFGRPA (B9).

### 5.2 SETBUSCON context byte

The context byte of SETBUSCON (B9, §4.3.7.3.27):

| Value | Group | Encoding |
|---|---|---|
| 0 | – | reserved |
| 1–63 | spec version | bits 7:6 = `00`; bit 5 = editorial revision (0: v1.Y.0, 1: v1.Y.1+); bit 4 = family (0: I3C, 1: I3C Basic); bits 3:0 = minor version Y (`0000` illegal) |
| 64–127 | other MIPI working groups | higher-level protocols from other MIPI specs |
| 128–191 | other standards organisations | assigned by the I3C WG, published in the bus-context registry (131–191 still free) |
| 192–255 | vendor custom | not tracked by MIPI |

Worked examples: I3C v1.1.0 = `0x01`, I3C v1.1.1 = `0x21`, I3C v1.2.0 = `0x02`,
I3C Basic v1.1.1 = `0x31`, **I3C Basic v1.2.0 = `0x12`**.

### 5.3 Defining byte for core CCCs

Every defining byte a core CCC can carry, collected (details in B9):

| CCC | Defining bytes |
|---|---|
| ENTTM | 0x00 exit test mode, 0x01 vendor test mode (random PID low half) |
| RSTACT | 0x00 no reset, 0x01 peripheral, 0x02 whole target, 0x03 debug network adaptor, 0x04 Virtual Target detect; 0x81–0x84 read back times / VT indication |
| MLANE | 0x00 SDR-ML frame format, 0x20 HDR-DDR-ML, 0x21 HDR-TSP-ML (not Basic), 0x23 HDR-BT; 0x7F reset ML; 0x9B group ML capabilities; 0x9C group ML report; 0xFF get ML capabilities |
| GETSTATUS | 0x00 TGTSTAT, 0x91 PRECR, 0xD7 NASTAT, 0xD8 SCMSTAT |
| ENDXFER | 0x7F / 0x55 ternary-mode set-up and confirm (not Basic), 0xF7 HDR-DDR early-termination parameters, 0xAA HDR-DDR confirm and start, 0xFC monitoring-device termination (not Basic) |
| GETMXDS | 0x00 WRRDTURN, 0x91 CRHDLY |
| GETCAPS | 0x00 TGTCAPS, 0x5A TESTPAT, 0x91 CRCAPS, 0x93 VTCAPS, 0xD7 DBGCAPS |

A pattern worth noticing: **0x91** means "controller-capable device" in GETSTATUS
(PRECR), GETMXDS (CRHDLY) and GETCAPS (CRCAPS); **0xD7/0xD8** are Debug WG
codes. Defining byte **0x00** is always equivalent to "no defining byte".

### 5.4 GETCAPS capability bits

**Format 1** (no defining byte): the target returns GETCAP1–2, –3 or –4. A v1.0
target may return only GETCAP1 (the old GETHDRCAP format), which a v1.1+ controller
must accept. **v1.1+ targets return at least 2 bytes.**

**GETCAP1**: HDR modes supported.

| Bit | Mode |
|---|---|
| 0 | HDR-DDR (mode 0) |
| 1, 2 | HDR-TSP, HDR-TSL (not in Basic) |
| 3 | HDR-BT (mode 3) |
| 4–7 | modes 4–7, reserved |

**GETCAP2**:

| Bits | Field |
|---|---|
| 7 | can emit the CRC word when an HDR-DDR transfer is aborted |
| 6 | can issue a write abort in HDR-DDR |
| 5:4 | group addresses: 0 none, 1 one, 2 two, 3 three or more |
| 3:0 | **spec minor version**: 1 = v1.1.1, 2 = v1.2; 0 illegal. Full-I3C devices use the same encoding for their I3C version |

**GETCAP3**:

| Bit | Field |
|---|---|
| 7 | supports at least one timing-control mode (v1.2+; reserved before, see below) |
| 6 | sends **Pending Read Notification** IBIs (B7) |
| 5 | supports HDR-BT **CRC-32** |
| 4 | supports a defining byte for **GETSTATUS** |
| 3 | supports a defining byte for **GETCAPS** |
| 2, 1 | D2DXFER IBI / D2DXFER (not in Basic) |
| 0 | supports multi-lane |

**GETCAP4**: which HDR modes support CCCs. Same bit layout as GETCAP1 (bit 0
HDR-DDR CCCs, bit 3 HDR-BT CCCs, …).

> **Spec inconsistency: read this before you implement.** The GETCAP3 table
> assigns **bit 3** to "defining byte support in GETCAPS" and **bit 4** to
> "defining byte support in GETSTATUS". But the prose in §4.3.7.3.19 and §5.4.1
> says a target supporting GETCAPS format 2 "shall return 1'b1 in bit 4 of
> GETCAP3". A robust controller should treat **either bit** as permission to
> *try* GETCAPS with a defining byte. That's safe, because an unsupported
> defining byte is simply NACKed (single retry, then assume zeros). A target
> supporting both features should set both bits. Report it as a possible erratum
> through your MIPI contact.

**Timing-control bit history:** in v1.1.1 and older, GETCAP3[7] was reserved.
Check GETCAP2[3:0] first: if the target says v1.1.1, ignore GETCAP3[7] and probe
with a speculative GETXTIME (ACK = supported). For v1.2+ targets, only those with
GETCAP3[7] = 1 need GETXTIME.

#### 5.4.1 GETCAPS format 2

GETCAPS **with a defining byte**; the reply length depends on the byte. The
controller must first confirm support (see the inconsistency note above).

| DB | Name | Bytes returned | When |
|---|---|---|---|
| 0x00 | TGTCAPS | 1–4 | same as format 1 |
| 0x5A | TESTPAT | 4 | fixed signal-integrity pattern; recommended for Debug-over-I3C targets |
| 0x91 | CRCAPS | 1–2 | controller-capable devices; recommended for v1.1.1+ with BCR[7:6] = `01` |
| 0x93 | VTCAPS | 1–2 | **required** for v1.1.1+ devices presenting multiple Virtual Targets (BCR[4] = 1) |
| 0xD7 | DBGCAPS | 1–N | Debug-over-I3C devices |
| 0xE0–0xFE | vendor | | |
| others | reserved | | |

#### 5.4.2 Read fixed test pattern (GETCAPS format 2, defining byte TESTPAT 0x5A)

The target returns the fixed 32-bit pattern **0xA5 0x5A 0xA5 0x5A**. The
alternating bits stress edges and crosstalk, so the controller can use it for
signal-integrity and speed testing (e.g. find the fastest SCL that still reads it
correctly). The controller may stop after any byte. All Debug-capable devices
*should* support it, and so should other targets sharing a bus with one.
Unsupported → NACK. Vendors may add other test-pattern defining bytes.

> **Design note.** TESTPAT gives you an in-system eye test with no extra
> hardware: sweep SCL frequency and duty cycle (B3, §4.3.2.4.1), read TESTPAT from
> each target, and log the passing window per device. That's the production
> version of this repo's `test_read_sampling_margin`.

#### 5.4.3 Get controller feature capabilities (GETCAPS format 2, defining byte CRCAPS 0x91)

What a would-be controller can do once it holds the role. The Active Controller
uses it to decide whether to accept that device's Controller Role Request.
Controller-capable devices should support it; they **must** if they differ from
the defaults or have limits as Active Controller. Non-controllers NACK. Returns
CRCAP1, or CRCAP1 + CRCAP2 (missing CRCAP2 = defaults).

**CRCAP1:**

| Bit | 1 means | 0 means |
|---|---|---|
| 2 | may use MLANE to reconfigure other targets | never uses MLANE on others |
| 1 | may manage group addresses; will announce changes with DEFGRPA | no group support: never sends SETGRPA/RSTGRPA, ignores DEFGRPA, never sends it before a handoff |
| 0 | supports Hot-Join as Active Controller (ACKs requests, runs DAA, sends DEFTGTS) | NACKs Hot-Joins (may send DISEC(DISHJ)) |

**CRCAP2:**

| Bit | Meaning when 1 |
|---|---|
| 3 | **delayed handoff**: needs extra time to process broadcast CCC data before accepting the role (poll it with GETSTATUS(PRECR)) |
| 2 | **deep-sleep capable**: may miss DEFTGTS/DEFGRPA while asleep (check with PRECR, re-broadcast) |
| 1 | **controller pass-back**: hands the role back to the previous controller (via GETACCCR) once its own tasks are done |
| 0 | may accept IBIs as Active Controller (enables them on taking the role; must disable them before passing it on). 0 = NACKs all IBIs |

#### 5.4.4 Get debug feature capabilities (GETCAPS format 2, defining byte 0xD7 DBGCAPS)

For devices implementing MIPI Debug over I3C. DBGCAP1 = supported Debug-over-I3C
version (required); further bytes are defined by that spec. The controller must
not assume any debug feature beyond what it actually received. Non-debug devices
NACK.

#### 5.4.5 Get Virtual Target capabilities (GETCAPS format 2, defining byte 0x93 VTCAPS)

**VTCAP1:**

| Bits | Field |
|---|---|
| 5 | shared peripheral logic, supports RSTACT Virtual Target Detect (required for type 5, recommended for others) |
| 4 | **side effects**: configuration CCCs to this Virtual Target's address may affect other Virtual Targets of the device |
| 2:0 | Virtual Target type: 0 none; 1 bridge configured with SETBRGTGT; 2 bridge that configures itself; 3 routing device (SETROUTE); 4 mixed-function debug Virtual Target (one address for debug + application); 5 multiple Virtual Target addresses with shared peripheral logic; 6 hub with pass-through; 7 reserved |

**VTCAP2** (types 1, 2, 3 only):

| Bits | Field |
|---|---|
| 4:3 | bus context and event enables for downstream devices: 0 managed automatically; 1 re-broadcast to all downstream devices (may ask the Active Controller for a fresh configuration); 2 cached and applied to newly joined downstream devices |
| 2 | 1 = transparently remaps downstream addresses (hides them from this bus) |
| 1:0 | interrupts from downstream devices: 0 neither coalesce nor route; 1 must coalesce under this address; 2 must route using their Virtual Target addresses; 3 may do either |

### 5.5 In-Band Interrupt MDB (Mandatory Data Byte)

The MDB value ranges, as in B7 (§4.3.6.2.1): MDB[7:5] = interrupt group
(`000` user, `001` I3C WG, `010` other MIPI groups, `011` non-MIPI, `100` timing,
`101` **pending read notification**, `110`/`111` reserved); MDB[4:0] = specific
interrupt. Named values: I3C WG 0x0D (error with extra payload bytes), 0x0E
(generic error, no extra bytes), 0x12 (monitoring-device interrupt enabling), 0x17
(D2DT); pending-read 0x0E = **MCTP packet (for DMTF)**, 0x10–0x1F vendor. The live
list is MIPI's MDB registry.

## Check yourself

1. Encode the SETBUSCON byte for I3C Basic v1.1.0, and explain why the spec has no
   encoding for v1.0.
2. A target returns 2 GETCAPS bytes: `0x09 0x12`. What does it support, which spec
   version is it, and may you send it GETSTATUS with a defining byte?
3. A secondary controller reports CRCAP2 = `0x06`. What must the Active Controller
   do before offering it the role?
