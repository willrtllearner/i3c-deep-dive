# B2 · Bus configuration and characteristic registers

I3C Basic v1.2 §4.3.1. This is where a bus *design* starts: which roles are on
it, what each role is obliged to do, which legacy I2C devices you may allow, and
the three registers that describe every device.

## 4.3.1 Bus configuration

A real bus can hold any mix of: a Primary Controller, Secondary Controllers,
I3C targets, legacy I2C targets, and **composite devices** that present several
*Virtual Targets* (each with its own dynamic address, served by shared
peripheral logic). Bridges (to I2C/SPI) and routing devices (to another I3C bus)
also appear as one or more Virtual Targets.

Two configurations deserve to be recognised on sight:

- **Normal bus.** One Primary Controller, possibly secondary controllers, I3C
  targets and some I2C targets.
- **Minimal point-to-point bus.** A single controller gives the *same* dynamic
  address (7'h01 is reserved for this, see B3) to one or more targets that only
  ever receive writes: no IBIs, no reads. It trades the whole addressing model
  for simplicity (SETDASA point-to-point mode, B9).

> **Design note.** A secondary controller keeps the *same* dynamic address
> whether it is acting as a target or as Active Controller. Your address
> allocator must never reuse it.

### 4.3.1.1 I3C Basic device characteristics

The spec's responsibilities table boils down to these rules:

| Responsibility | Primary Ctrl | Secondary Ctrl | SDR-only Primary | SDR-only Secondary | I3C Target | SDR-only Target |
|---|---|---|---|---|---|---|
| Manage SDA arbitration (IBI, Hot-Join, DAA) | yes | yes | yes | yes | – | – |
| Assign dynamic addresses | yes | optional | yes | optional | – | – |
| Assign addresses after Hot-Join | yes | optional | yes | optional | – | – |
| Self-assign its own dynamic address | yes | – | yes | – | – | – |
| Static I2C address | optional | optional | optional | optional | optional | optional |
| Keep a table of targets' addresses and characteristics | yes | yes | yes | yes | – | – |
| Be accessed in at least one HDR mode | yes | yes | – | – | yes | – |
| Control the bus in at least one HDR mode | yes | yes | – | – | n/a | n/a |
| Generate the HDR Exit Pattern (error recovery) | yes | yes | yes | yes | – | – |
| Recognise the HDR Exit Pattern | yes | yes | yes | yes | yes | yes |

Three consequences:

1. **Every target needs an HDR Exit detector**, even an SDR-only one that will
   never support HDR. It is the universal "get back in sync" mechanism.
2. **SETDASA and SETAASA are for the Primary Controller during initialisation
   only.** A secondary controller acting as Active Controller may run ENTDAA
   (for example after a Hot-Join), but not SETDASA/SETAASA.
3. **Every controller-capable device must store the bus's device table**
   (addresses, BCR/DCR/LVR), because it might become Active Controller later.

**I2C features on an I3C bus.** An I3C target may have I2C features for use on a
legacy bus, but on an I3C bus:

| I2C feature | On an I3C Basic bus |
|---|---|
| Fm / Fm+ speed | required (for the I2C part of a mixed bus) |
| Static I2C address | desirable (enables SETDASA / SETAASA) |
| HS / UFm speed, 10-bit addressing, 20 mA drivers, I2C AC timing | not used |
| 50 ns spike filter | not used; **must be disabled** at full I3C speed |
| Clock stretching | **not allowed** |
| I3C reserved addresses as static address | **not allowed** |

Once a target sees the first `7E/W` header it switches off the I2C features
that I3C doesn't use (B3, §4.3.2.1.1).

**Legacy I2C-only target categories.** Bus performance is decided by the worst
legacy device, so only three categories may be connected:

| Index | 50 ns spike filter | Tolerates max I3C fSCL | What it means for the bus |
|---|---|---|---|
| 0 | yes | n/a | The filter hides I3C SCL pulses: full-speed SDR and HDR are possible as long as SCL high stays ≤ tDIG_H_MIXED |
| 1 | no | yes | Sees I3C clocks but survives them at full fSCL |
| 2 | no | no | Forces the whole bus to I2C-compatible speeds |

No device on an I3C bus may use an I2C static address that would be caught as
an address error type **TE0** (the 7E single-bit-error addresses, B3/B10).

### 4.3.1.2 I3C characteristics registers

Three read-only registers describe devices. A device without them must not be
connected to an I3C bus.

- **BCR** and **DCR**: one pair per active role, associated with its dynamic
  address. Devices with several roles may share one pair or have one per role;
  composite devices *should* have one pair per Virtual Target.
- **LVR**: one per legacy I2C device. It is *virtual*: the device knows nothing
  about it; it lives in software (driver / board description) and is handed to
  the Primary Controller before bus configuration. The Primary Controller
  distributes LVRs to secondary controllers with **DEFTGTS**.

#### 4.3.1.2.1 Bus Characteristics Register (BCR)

| Bit | Field | 0 | 1 |
|---|---|---|---|
| 7:6 | Device role | `00` I3C target | `01` controller-capable (`10`, `11` reserved) |
| 5 | Advanced capabilities | none | supports optional features; ask with **GETCAPS** |
| 4 | Virtual Target support | plain device | is a Virtual Target or exposes downstream devices; ask with **GETCAPS(VTCAPS)** |
| 3 | Offline capable | always responds | may go offline (keeps its dynamic address) |
| 2 | IBI payload | IBIs carry no data | an accepted IBI is followed by one MDB, maybe more (T-bit continues) |
| 1 | IBI request capable | never raises IBIs | may raise IBIs |
| 0 | Max data speed limitation | none | limited: controller **must** read GETMXDS |

History matters when you interoperate:

- In I3C v1.0, BCR[5] meant "HDR capable, read GETHDRCAP". From v1.1 it means
  "advanced capabilities, read GETCAPS" (same CCC code, renamed). The two are
  interoperable.
- In I3C Basic v1.0, BCR[4] meant "bridge device". From v1.1 it means "Virtual
  Target or exposes downstream devices".

> **Pitfall.** BCR[2] must agree with what the controller expects. If the
> controller's per-device "IBI has payload" setting (HCI: DAT `IBI_PAYLOAD`) is
> 0 while BCR[2] = 1, then after the ACK the target drives its MDB while the
> controller drives STOP. That is SDA contention. The reference testbench
> proves the monitor catches it: `test_ibi_payload_mismatch_is_caught`.

> **RTL note.** BCR[0] is not decoration. A target whose SCL-fall-to-data time
> (tSCO) exceeds 20 ns **must** set it (§4.3.7.3.18). The reference oversampled
> target needs about 25–30 ns, so as a product it would have to set BCR[0] and
> answer GETMXDS. `test_read_sampling_margin` shows the failure that happens
> otherwise.

#### 4.3.1.2.2 Device Characteristics Register (DCR)

An 8-bit device-type code (accelerometer, gyroscope, composite device, …) from
MIPI's public DCR registry; 0 = generic device. Software uses it to bind
drivers (Linux: `I3C_CLASS(dcr, …)`). The DCR registry is maintained outside
the spec, so look up current values in MIPI's registry rather than in old
documents.

#### 4.3.1.2.3 Legacy Virtual Register (LVR)

| Bits | Field | Values |
|---|---|---|
| 7:5 | Legacy I2C-only index | `000` index 0 (spike filter), `001` index 1 (no filter, tolerates max fSCL), `010` index 2 (no filter, not tolerant), `011`–`111` reserved |
| 4 | I2C mode indicator | 0 = Fm+, 1 = Fm |
| 3:0 | reserved for MIPI | 0 reserved; 1–15 codes describing the device's function |

The Primary Controller always knows every LVR; it uses index and mode to
decide the fastest legal bus timing. Linux encodes the same fields with
`I3C_LVR_I2C_INDEX()` and `I3C_LVR_I2C_FM_MODE`.

## Check yourself

1. Your bus has one index-2 I2C device. What does that do to HDR-DDR, and why?
2. A composite device exposes three Virtual Targets but only one BCR/DCR pair.
   What can go wrong when the controller reads GETCAPS on one of them?
3. Why must secondary controllers receive the LVRs (via DEFTGTS) even though
   they may never talk to an I2C device?
