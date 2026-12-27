# B17 · HDR ternary (F002) and HDR-BT mode (F003)

I3C Basic v1.2 §6.3 and §6.4. Ternary modes are a placeholder in Basic. HDR-BT ("bulk
transport") is the fast, byte-oriented, multi-lane-ready mode: 7-byte header, 33-byte
data blocks, a 6-byte CRC block with **receiver verification**, optional target-driven
SCL and a data-delay mechanism. This chapter covers every byte, bit-packing table and
handoff.

## 6.3 F002: HDR Ternary Modes

| Field | Value |
|---|---|
| Feature ID | F002 (HDR-TSP / HDR-TSL) |
| Version | 1, last updated in I3C v1.2 |
| Incompatible with | **F008** D2D tunnelling |
| In I3C Basic | **no**; the section is withheld from Basic (contact MIPI) |

Ternary modes encode symbols on **both** SCL and SDA (3 states per symbol pair), so SCL
is no longer a pure clock. A Basic device still has to **tolerate** them: it ignores the
bus and waits for the Exit Pattern (B12). That's why the ENTHDR1/ENTHDR2 codes exist in
the CCC table even though Basic can't use them.

## 6.4 F003: HDR-BT Mode

| Field | Value |
|---|---|
| Feature ID | F003 |
| Version | 1, last updated in **I3C Basic v1.2** |
| Incompatible with | **F008** D2D tunnelling |
| In I3C Basic | **yes** |

### 6.4.1 Scope and purpose (informative)

A device implementing F003 implements every *shall* in §6.4.3, any *may*s it likes, and
is recommended to follow the *should*s.

### 6.4.2 Technical overview (informative)

HDR-BT is a **clock-and-data, DDR-style, byte-stream** mode designed for maximum
throughput, especially on **multi-lane** buses (SDA[3:0]).

| Lanes | Raw vs SDR (same f) | Real vs SDR | Real vs HDR-DDR | Real at 12.5 MHz |
|---|---|---|---|---|
| Quad (SDA[3:0]) | 8× | ≈8.7× | ≈4.8× | ≈97 Mbit/s (12 MB/s) |
| Dual (SDA[1:0]) | 4× | ≈4.36× | ≈2.4× | ≈48 Mbit/s |
| Single (SDA) | 2× | ≈2.18× | ≈1.2× | ≈24 Mbit/s |

(Real-vs-SDR is higher than raw-vs-SDR because SDR spends 1 bit in 9 on the T-bit/ACK,
while BT spends 1 byte in 33.)

Entry with **ENTHDR3 (0x23)**, exit with the Exit Pattern, messages separated by Restart,
as for every HDR mode.

What it adds beyond speed:

- **CRC-16 (mandatory) or CRC-32 (optional)**, **plus a receiver verify step**: the
  receiver tells the sender whether the CRC matched. So the sender knows for sure whether
  it can free its buffer or must resend (now or later).
- **Optional target-driven SCL for reads.** On long lines this removes the clock-out →
  data-in round trip that limits read speed.
- **Command/control separated from data:** a 4-byte command field (index, command,
  32-bit file-style offset, length) in the header, then pure data.
- **Wide blocks** (32 data bytes) that map naturally onto SRAM, AXI/OCP-style buses and
  block ciphers (64/128-bit). The last block can be **ragged** (2, 4, … 32 bytes).
- **The same protocol on 1, 2 or 4 lanes.** Single-lane just takes 4× the clocks of quad.
- **Fully registered** on both sides: no same-cycle combinational decisions are needed.

### 6.4.3 Technical specification

The transport is **purely byte-oriented**: no parity or preamble bits inside the stream,
just bytes, including control bytes.

The wire form is DDR: the lanes change after each SCL edge and are sampled on the next
edge, using a **setup-time model** (not a hold-time model):

- controller writing (drives SCL and data): data changes only **after SCL has fully
  transitioned** (as in normal I3C);
- target reading, controller drives SCL: data changes only **after the target has
  detected** the SCL edge;
- target reading and driving SCL itself: data changes only after its own SCL has fully
  transitioned.

**Entry waveforms** (Figs. 131, 132), the same as the template in B15 §6.1.4:

- after ENTHDR3's T-bit falling edge, the controller sets SDA[0] during SCL low. The first
  rising edge (C1) samples **Address bit 0, which is the RnW bit**;
- after a Restart, the validating SCL pulse falls, the controller sets SDA[0], and C1
  samples it.

The **Header Block always uses the bus-wide HDR-BT lane configuration** (the
"currently configured HDR-BT Data Transfer Coding", §6.7.3.5.3.1; see B20), with the
data-byte and transition-byte packings below.

**A typical frame** (Fig. 133):

```
S/Sr 7E/W ACK ENTHDR3 T │ Header(cmd) Data… CRC │ Restart │ Header(cmd) [no data] │ Restart │ … │ Exit P
```

A transfer is either **Header + ≥1 Data Block + CRC Block**, or a **Header alone** (a
write with no data: no data blocks and no CRC block). The order of transfers in the
figure is just an example. CCC flows (6.4.3.4) also use these elements.

#### 6.4.3.1 SDA lane bit packing: data bytes (commands, data, CRC)

**LSB first** (unlike SDR, which is MSB first). Each half-clock carries one bit per lane:

| Lanes | Clock 0 (rise, fall) | Clock 1 | Clock 2 | Clock 3 |
|---|---|---|---|---|
| **Single**: SDA[0] | b0, b1 | b2, b3 | b4, b5 | b6, b7 |
| **Dual**: SDA[0] | b0, b2 | b4, b6 | | |
| **Dual**: SDA[1] | b1, b3 | b5, b7 | | |
| **Quad**: SDA[0..3] | rise: b0, b1, b2, b3; fall: b4, b5, b6, b7 | | | |

So **one byte takes 4 clocks (single), 2 clocks (dual) or 1 clock (quad)**. In dual and
quad, consecutive bits go *across* lanes first, then across time.

#### 6.4.3.2 SDA lane bit packing: transition bytes

**Transition bytes** (Transition, Transition_Control, Transition_Verify) always start on
SDA[0] with the I3C **"Park1, High-Z"** idiom:

- **bit 0 = Park1:** SDA[0] driven high by the current sender for the rising edge;
- **bit 1 = High-Z:** the sender releases SDA[0] for the falling edge, and the other side
  may pull it low (ACK, terminate or verify, depending on the byte).

A received byte therefore has bits[1:0] = **11** if nobody pulled low. Because bit 1
must be on SDA[0] at the first falling edge, the data packing has to be reshuffled
("swizzled") for multi-lane:

| Lanes | Change vs data packing |
|---|---|
| Single | none: Park1, High-Z, b2, b3 … b7 in order |
| Dual | SDA[0]: Park1, High-Z, b4, b6 · SDA[1]: **b2**, b3, b5, b7 (**b2 takes b1's slot**) |
| Quad | rise: SDA[0] Park1, SDA[1] **b4**, SDA[2] b2, SDA[3] b3 · fall: SDA[0] High-Z, SDA[1] b5, SDA[2] b6, SDA[3] b7 (**b4 takes b1's slot**) |

> **Why it matters.** The lane position of bits 2, 3 and 4 tells you **when the
> receiver learns them relative to its High-Z vote**. In quad, bit 4 arrives at the
> same rising edge as Park1, *before* the vote. In single and dual it arrives later.
> That's exactly the problem described in the Data Block Delay section below.

#### 6.4.3.3 HDR-BT mode structured protocol elements

| Unit | Size | Notes |
|---|---|---|
| **Header Block** | 7 bytes | target or group plus direction, 4 command/index/length bytes, control, transition (where the target may take SCL on a read) |
| **Data Blocks** | 0…N × 33 bytes | 1 Transition_Control byte + 32 data bytes; the last block's processed length may be ragged |
| **CRC Block** | 6 bytes | CRC-16 or CRC-32 (selected by the controller in the header) + verify |

- The header follows the I²C/I3C habit: for writes the first bytes are the
  index/command; for reads, the header carries the index/command that a separate write
  would otherwise have carried. **The meaning is a contract between controller and
  target.**
- A **write with no data** (e.g. a broadcast CCC with no payload) sends **neither data
  blocks nor a CRC block**.

##### 6.4.3.3.1 Header Block

| Byte | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|
| Field | Address | Cmd0 | Cmd1 | Cmd2 | Cmd3 | Control | Transition |

**Address (byte 0):**

- dynamic address in [7:1], **[0] = RnW** (0 write, 1 read); or
- a **group address** in [7:1] with [0] = 0 (groups are always writes); or
- **7E** in [7:1]: CCC framing (6.4.3.4).

**Cmd0–Cmd3:** for a generic transfer (not 7E), free for command, index, offset, length
or maximum length, by contract. If the address is 7E: **the first header to 7E starts the
CCC modality**, with Cmd0 = CCC code and Cmd1 = DB. Later headers are CCC flow elements
until an end procedure. Only the CCCs allowed in HDR may be used (B15).

**Control (byte 5):**

| Bit | Meaning |
|---|---|
| 0 | RnW: **must equal Address[0]** |
| 1 | 0 = CRC-16, 1 = CRC-32. The controller mustn't choose CRC-32 for a target (or any group member) that lacks it; such a target **NACKs**. |
| 2 | Reads: 0 = controller drives SCL, 1 = **target drives SCL**. A target that can't drive SCL **NACKs**. Writes: reserved 0. |
| 3 | 0 = normal message, 1 = **continuation of a direct CCC** (a selector) |
| 4 | **1 = v1.2 "new framing"** (always 1 from v1.2); 0 = v1.1.1 framing |
| 5 | reserved 0 |
| 6 | **Parity 0** = XOR of the *even*-index bits of bytes 0–5 (Control only up to bit 4), **XOR 1** |
| 7 | **Parity 1** = XOR of the *odd*-index bits of bytes 0–5 (Control only up to bit 5) |

The parity covers everything sent so far, reserved fields included, but **not** the
transition byte, which hasn't been sent yet. **A target seeing bad parity should NACK.**
This is HDR-DDR's interleaved PA1/PA0 idea stretched over 46 bits.

**What the v1.2 "new framing" (Control bit 4 = 1) changed:**

1. Broadcast CCCs **no longer squeeze their first data bytes into Cmd1–Cmd3**: all data
   goes in data blocks.
2. **No CRC block for zero-byte transfers** (including header-only CCC elements). v1.1.1
   required a CRC block on every transfer.
3. **No end-modality header after broadcast CCCs**: the Restart ends the modality by
   itself.

Targets that must work with v1.1.1 controllers may also need to support the old framing
(bit 4 = 0).

**Transition (byte 6)**, using Park1/High-Z on SDA[0]:

- **bit 0** Park1 (controller);
- **bit 1** High-Z: the target (every member of a group) **pulls low to accept** the read
  or write; it leaves it alone to decline (6.4.3.7).
  - **Target-driven SCL:** on a read with Control bit 2 = 1 that the target accepts, the
    controller **also releases SCL during this half-clock**. The target **drives or holds
    SCL high** at that moment too (overlap), then makes the next edge itself. If the
    target hasn't driven the clock within **tBT_HO** after accepting, the controller takes
    it back.
- **bit 2, reads:** **0 = target may use Data Block Delay** (6.4.3.3.4); 1 = it mustn't.
  The controller mustn't allow delay if it has also enabled another target to terminate
  a long transfer. Writes: reserved 0.
- **bits 4:3** reserved 00.
- **bits 7:5** reserved forever. The controller drives the **last half-clock of the
  header high**, so the next sender can start Park1 cleanly:
  - write: single → bit 7 high on SDA[0] (bits 6:5 optional); dual → bits 7:6 high on
    SDA[1:0] (bit 5 optional); quad → bits 7:5 high on SDA[3:1];
  - read: single → bit 7 high on SDA[0]; dual → bit 6 high on SDA[0] and bit 7 **parked**
    (high then High-Z) on SDA[1]; quad → bits 7:5 **parked** on SDA[3:1]. The target then
    drives the first Transition_Control byte at the next rising edge.

(Earlier versions called bits 7:5 "000". Implementers now have to make sure every lane
is in a sane state for the handoff. Driving them high then High-Z after the last
half-clock is the simplest approach.)

##### 6.4.3.3.2 Data Blocks

`Transition_Control` + `Data 0 … Data 31` = **33 bytes**.

**Transition_Control:**

| Bits | Meaning |
|---|---|
| 0 | Park1, by the **data sender** (controller on writes, target on reads) |
| 1 | High-Z by the sender. **The receiver may pull low = terminate.** If it does, the sender drives the next SDA[0] bit of this byte low (not applicable to quad, because of the packing) and **sends a CRC block next**, skipping the 32 data bytes. Termination overrides Data Block Delay. |
| 2 | **1 = last data block** (CRC block follows). 0 otherwise, or (single lane only) if the receiver terminated. |
| 3 | parity adjust: **XOR(1, b2, b7..b4)**, making bits [7:2] odd parity. The receiver checks `XOR(1, b7..b2) == 0`. This is framing protection only; data is protected by the CRC. |
| 7:4 | last block: **number of byte-pairs − 1** (0xF = 32 bytes, 0x0 = 2 bytes). Otherwise bits 7:5 = 0 and bit 4 = (reads) **1 = Delay byte** / 0 = real block; (writes) 0. |

Framing errors: wrong parity, or Park1 not 1. Bit 1 may legitimately read 0 if the other
side (or a separately enabled target) terminated.

**My example values** (Park1 and High-Z both read 1):

| Case | Byte |
|---|---|
| normal (not last) block | **0x0B** |
| Delay byte (read) | **0x13** |
| last block, 32 bytes | **0xF7** (the spec uses this as its CRC example input) |
| last block, 2 bytes | **0x07** |

Data goes out Byte 0 → Byte 31. In a ragged last block the receiver ignores the padding
(which should be 0x00 but may be anything). Recommendation: make the last block's length
match the receiver's natural width (32/64 bits), or the cipher block (e.g. 128 bits for
AES).

##### 6.4.3.3.3 CRC Block

| Byte | 0 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| Field | Control | CRC0 | CRC1 | CRC2 (CRC-32) | CRC3 (CRC-32) | Transition_Verify |

**Control byte.** Its **bit 0 = 0**, unlike a data block's Park1 = 1, which is how the
receiver can tell "CRC block" from "another data block". It should be expected anyway,
since the previous block was marked last or was terminated.

| Bits | Value |
|---|---|
| 2:0 | 000 |
| 3 | parity adjust: XOR(1, b2, b7..b4) → bits [7:2] odd |
| 4 | 0 |
| 5 | **echo of the header's CRC type** (Control bit 1). Mismatch = error. |
| 6 | **0 = ended normally, 1 = last data block was terminated.** If this disagrees with what the receiver saw, that's an error, both ways. |
| 7 | reserved 0 |

Framing error if parity is wrong or bit 0 or bit 1 isn't 0.

**What the CRC covers:**

- every **non-last data block: all 33 bytes** (Transition_Control **and** 32 data bytes);
- the **last block:** its Transition_Control byte + only the **valid** data bytes (from
  the byte-pair count), not the padding;
- **Transition_Control bits are included exactly as they appeared on the wire**,
  including a terminate pulled low by the receiver;
- a **terminated** block contributes **only its Transition_Control byte**: never the data
  the sender intended to send next;
- **excluded:** the Header Block, **Delay bytes**, and the CRC block's own Control byte.

The receiver computes the same thing as it goes.

**CRC-16** (Control bit 1 = 0): polynomial **x¹⁶ + x¹⁵ + x² + 1** (0x8005, reflected
0xA001), **init 0xFFFF**, little-endian → **CRC0 = bits 7:0, CRC1 = bits 15:8**, CRC2 and
CRC3 = 0x00. That's the well-known *CRC-16/MODBUS*.

**CRC-32** (bit 1 = 1): the Ethernet polynomial **0x04C11DB7** (reflected 0xEDB88320),
**init 0xFFFFFFFF**, **no final inversion**, CRC0…CRC3 = bits 7:0 … 31:24. That's the
standard zlib CRC-32 *without* the final XOR (sometimes called JAMCRC).

**Single-byte check values** (from the spec, and reproduced by the models below):

| Byte | CRC-16 | CRC-32 |
|---|---|---|
| 0x00 | 0x40BF | 0x2DFD1072 |
| 0x91 | 0xEC7E | 0xAAF5B3A0 |
| 0xF7 | 0xC6FE | 0x0E2477CD |

```python
def bt_crc16(data):                       # data: bytes, in transmission order
    c = 0xFFFF
    for b in data:
        c ^= b
        for _ in range(8):
            c = (c >> 1) ^ 0xA001 if c & 1 else c >> 1
    return c                              # CRC0 = c & 0xFF, CRC1 = c >> 8

def bt_crc32(data):
    c = 0xFFFFFFFF
    for b in data:
        c ^= b
        for _ in range(8):
            c = (c >> 1) ^ 0xEDB88320 if c & 1 else c >> 1
    return c                              # note: NOT inverted at the end
```

(Watch out: `zlib.crc32` inverts at the end, so `zlib.crc32(b) ^ 0xFFFFFFFF` is the
HDR-BT value.)

**Transition_Verify** does two jobs:

1. **Handoff:** on a read it hands the SDA lanes, and SCL if the target was driving it,
   back to the controller.
2. **Verify:** the receiver says whether the CRC matched.

| Bits | Meaning |
|---|---|
| 0 | Park1 (data sender) |
| 1 | High-Z by the sender. **Receiver pulls low = CRC OK.** Left high = mismatch. |
| 4:2 | **000 always**. These can never carry status, because the packing differs by lane config. |
| 7:5 | reserved 000 |

Details:

- **Target-driven SCL:** the target hands back SCL in the second half-clock. The
  controller drives or holds SCL high to match, then makes the next edge. If the target
  stops clocking for more than **tBT_FREQ**, the controller takes over (it has probably
  lost framing).
- **Read, after bit 1:** the target releases SDA[0].
  - single or dual: if the controller didn't verify (left it high), it **pulls SDA[0] low
    after bit 1** anyway, unless it lost framing;
  - quad: if it didn't verify, SDA[0] stays high to the end of the byte.
  - The target drives **extra lanes low** during the first half-clock and High-Z for the
    second. The controller then takes them over and drives them low as needed.
- **Write:** the controller makes bits 4:2 = 000 after giving the receiver its verify
  chance:
  - single or dual: not verified → the controller pulls SDA[0] low after bit 1 and holds
    it low to the end (or, by prior agreement, drives any future-defined bits 7:5), then
    pulls SDA[0] high before the Restart or Exit;
  - quad: not verified → SDA[0] stays high to the end;
  - extra lanes: driven low in the first half-clock, then kept low (or as agreed).
- The CRC-block diagrams show bits 7:5 = 0.

> **The verify bit is the big idea.** It turns HDR-BT into a **reliable transport**.
> The controller's host can run a sliding window like TCP: queue 1–10 KB messages,
> collect verify results in a pipeline, free buffers that passed, resend those that
> failed. No CPU polling per transfer.

##### 6.4.3.3.4 Data Block Delay mechanism

Lets a **target** buy time on **reads** while it prepares data. It's mainly for when the
controller drives SCL, but it's also useful with target-driven SCL, because the
controller keeps the ability to terminate instead of waiting out a long stall.

**Flow:**

1. The controller allows it by sending **Transition bit 2 = 0** in the header.
2. Before any data block except the last, the target either:
   - sends a **real block** (Transition_Control bit 4 = 0, then 32 bytes), or
   - sends a **Delay byte**: a lone Transition_Control byte (Park1/High-Z, the controller
     leaves it high) with **bit 4 = 1**, and no data bytes.
3. At most **tBT_DBD** Delay bytes in a row; then it must send a real block or a **last
   data block** (ending the read).
4. The controller checks bit 4 to tell Delay bytes from real blocks, and may terminate
   during any Delay byte's Park1/High-Z.

**The timing subtlety.** With the transition swizzle, **bit 4 arrives before the
High-Z vote in quad, but after it in single and dual.** So in single and dual the
controller can only react to "this is a Delay byte" at the **next** Delay byte or block.

Rules and fallbacks:

- Allowed repeatedly, before the first or any later block, while not "last" and not
  terminated.
- **Don't allow delay if another target has been enabled to terminate** (e.g. reading
  from A while B has the right to terminate): B may not track delay bytes correctly.
- **No delay allowed and can't keep up?** The controller must slow SCL (by contract or
  prior discovery), or the target ends early with a short last block.
- **No discovery mechanism** is defined for sustainable HDR-BT read rate, or for delay
  support: use a private contract or other configuration.
- The target **can't flag an "unexpectedly short" end**. The controller must cope with
  reads that end early, using its higher-level protocol.

##### 6.4.3.3.5 Performance

At 12.5 MHz (scale linearly with f):

| Measure | Raw | Real data (single / dual / quad) | Formula |
|---|---|---|---|
| data blocks | 25 / 50 / 100 Mbit/s | 24 / 48 / 96.97 | 32/33 × raw |
| 1 KB message | | 23.96 / 47.9 / 95.8 | 1024/(1024+12) × 32/33 × raw |
| 10 KB message | | 24 / 48 / 96.86 | 10K/(10K+12) × 32/33 × raw |

(The message formula is slightly off, by 12 × 33/32 bytes of header and CRC overhead; the
spec says so itself.)

**Termination latency** (12.5 MHz, worst / average, plus CRC block):

| Lanes | Worst | Average | + CRC block |
|---|---|---|---|
| single | 10.5 µs | 5.28 µs | 1.92 µs |
| dual | 5.28 µs | 2.64 µs | 0.96 µs |
| quad | 2.64 µs | 1.32 µs | 0.48 µs |

(Worst case = you just missed a Transition_Control vote and must wait a whole 33-byte
block.)

Parity is used lightly, mainly to catch framing errors. **The final verify proves both
bits and framing.**

#### 6.4.3.4 CCC transmission in HDR-BT mode

The concrete HDR-BT version of the generic HDR CCC flow (B15 §6.1.3).

**Broadcast** (Fig. 134): Indicator Block (header to 7E: Cmd0 = CCC, Cmd1 = DB, Cmd2 =
sub-command, Cmd3 = 0, Control W) → Transition (ACK) → **only if the CCC has data:** data
block(s) + CRC block → Restart (the modality ends) or Exit.

**Direct** (Fig. 135): Indicator Block (7E, Cmd0 = direct CCC, Cmd1 = DB, rest 0) →
**no data and no CRC** → Restart → Selector Block (address, Cmd0 = sub-command, Control
bit 3 = 1, W or R) → ACK → data blocks + CRC (writes with data, or reads) → Restart +
next selector, or an end procedure. Direct data may use the **target's own lane
configuration**.

##### 6.4.3.4.1 HDR-BT CCC Header Block

Two kinds: Indicator and Selector.

###### 6.4.3.4.1.1 HDR-BT CCC Indicator Block

A Header Block and a **common flow element**, always in the bus-wide HDR-BT coding:

- byte 0 = **7E**/W;
- Cmd0 = **CCC code** (bit 7 = 0 broadcast, 1 direct, as everywhere);
- Cmd1 = **DB** (0x00 if none);
- Cmd2 = **sub-command (broadcast only)**, 0x00 otherwise or for direct;
- Cmd3 = 0x00 (reserved);
- Control: bit 0 = 0 (W), **bit 3 = 0 (start of a CCC)**, **bit 4 = 1 (new framing)**.

(Before v1.2, broadcast data rode in Cmd1–Cmd3. Controllers may need that old framing for
old targets.)

Under the new framing: broadcast data always goes in data blocks; no CRC block for
zero-byte elements; no end-modality header after broadcasts.

After the Indicator: **broadcast** → data blocks + CRC only if there's data, then the
modality ends at the Restart. **Direct** → never data or CRC; the modality continues
through segments until an end procedure.

###### 6.4.3.4.1.2 HDR-BT CCC Selector Block

Also a common element, in the bus-wide coding:

- byte 0 = target or group address (+R/W);
- Cmd0 = **sub-command** of the direct CCC (or 0x00);
- Cmd1–Cmd3 = 0x00;
- Control: bit 0 = W (direct write/SET) or R (direct read/GET; **groups only for W**),
  **bit 3 = 1 (continuation)**, bit 4 = 1.

##### 6.4.3.4.2 HDR-BT CCC Data Block

###### 6.4.3.4.2.1 Broadcast CCC flow

A standard data block of up to 32 bytes, a **common element** in the bus-wide coding.
**Targets should not terminate a broadcast** (pulling SDA[0] low in Transition_Control):
that would cut the data off for everyone.

###### 6.4.3.4.2.2 Direct CCC flow

A **per-target element**, in the **addressed target's (or group's) ML frame format and
coding**. That may be wider than the selector's coding, so **both sides must switch packing
mid-flow**.

- Write segment with data: data blocks + CRC, then the next segment or an end procedure.
- Write segment **without** data: no data, no CRC; next segment or end procedure.
- Read segment: if ACKed, the target sends data + CRC; then the next segment or end.
- The Indicator never carries data or CRC.

##### 6.4.3.4.3 HDR-BT CCC CRC Block

The termination marker is the standard CRC block. **For zero-byte writes there's no CRC
block.** Instead, the **Transition byte of the Indicator or Selector acts as the
termination marker**, followed by an end procedure or (for direct) Restart + the next
selector.

###### 6.4.3.4.3.1 Broadcast CCC flow

After the last broadcast data block the controller sends a CRC block: a common element,
in the same coding as the data blocks.

###### 6.4.3.4.3.2 Direct CCC flow

None after the Indicator. After a segment: a **per-target element**, in the same coding
as that segment's data blocks.

##### 6.4.3.4.4 HDR-BT CCC Indicator Block ACK

Targets that support CCCs in HDR-BT ACK the Indicator via the header's Transition byte
(bit 1 pulled low):

- **bad header parity → shall NACK** (probably a transmission error);
- **old target that doesn't understand Control bit 4 = 1 → should NACK**;
- **otherwise ACK**, for broadcast and direct alike.

For a **direct** CCC, every receiver **captures the code and DB** and uses them if a
later selector addresses it. Its ACK means "I understand the framing, I've captured the
code, I'm ready to match the next selector and decide". **No ACK at all** → the
controller shall run an end procedure; it may also recover (e.g. exit and resend in SDR).

##### 6.4.3.4.5 HDR-BT CCC Write Segment

- Selector (address or group, W) + data blocks if the CCC needs data; **none** (and no
  CRC) if it doesn't.
- The target decides at the selector, using the **cached** code and DB, and ACKs or
  NACKs via the Transition byte.
- Rejected → Restart + another segment, or an end procedure. (A group rejection shows
  only if **no** member accepts.)
- Accepted → data blocks + CRC block, or nothing for zero-byte writes.
- Then Restart + next segment, or an end procedure.

##### 6.4.3.4.6 HDR-BT CCC Read Segment

- Selector (R, address) + turnaround.
- The target accepts by ACKing and sending data blocks, or rejects by not ACKing.
- Accepted → the controller yields; the target sends data, then the **CRC block**, then
  yields back.
- Then Restart + segment, or an end procedure.

##### 6.4.3.4.7 HDR-BT CCC End Procedures

###### 6.4.3.4.7.1 Option 1: For Direct CCCs Only: End HDR-BT CCC Followed by New HDR-BT CCC

Restart → a **new Indicator** (Control bit 3 = 0 means "start of CCC", which implicitly
ends the direct framing) in the common coding → targets ACK → the new broadcast or
direct flow.

###### 6.4.3.4.7.2 Option 2: For Direct CCCs Only: End HDR-BT CCC Followed by HDR-BT Generic Transaction (+ Optional HDR Exit)

Restart → a special Header Block: **7E with R** (Control bit 0 = 1, bit 3 = 0, bit 4 = 1),
common coding, no CCC, no DB, **no data, no CRC**. **Read-from-7E is otherwise
meaningless**, so it can't be confused with an Indicator. **Targets do not ACK it**; they
recognise the pattern and end the modality. Then:

- Restart → normal HDR-BT transfers (unless the next header is to 7E, i.e. a new
  broadcast CCC); or
- Exit → SDR.

###### 6.4.3.4.7.3 Option 3: For Broadcast CCCs Only: Send HDR Restart Pattern

After a broadcast CCC the modality has **already ended**. A Restart, then any HDR-BT
transfer.

###### 6.4.3.4.7.4 Option 4: End HDR-BT CCC and Return to SDR Mode

Just the Exit Pattern.

| | After a broadcast | After a direct |
|---|---|---|
| Next: new CCC | Restart + Indicator (no end needed) | Option 1 |
| Next: normal transfers | Option 3 | Option 2 → Restart |
| Next: SDR | Option 4 | Option 2 → Exit, or Option 4 |

#### 6.4.3.5 Options

- **CRC-16 is mandatory**; **CRC-32 is optional**, reported as **GETCAP3 bit 5 = 1**
  (GETCAPS format 1, third byte).
- **Controller-driven SCL on reads is mandatory**; **target-driven SCL is optional** and
  not discoverable. The controller can just try Control bit 2 = 1. A target that can't
  NACKs, and the controller should retry with bit 2 = 0, which an otherwise valid request
  should get ACKed.
- **Data Block Delay is optional**, and also not discoverable. A target without it
  **ignores** the permission bit and must send full blocks (except the last), or:
  - if it drives SCL: slow the clock or end early;
  - if it doesn't: end early.
  A target with delay support, when permitted, may use delay bytes too.

> **Spec nuance.** §6.4.3.5 says the delay permission is "Bit[2] of the **Control**
> byte", but §6.4.3.3.1 and the flow figures put it in **Transition bit 2**, and
> Control bit 2 is the SCL-source bit. Follow 6.4.3.3.1 (Transition bit 2); the "Control"
> wording is a slip.

#### 6.4.3.6 Diagrams

The timing figures (Figs. 137–145) show each block in each lane configuration. Clock
counts per block:

| Block | Single | Dual | Quad |
|---|---|---|---|
| Header (7 bytes) | 28 clocks (C1–C28) | 14 | 7 |
| Data block (33 bytes) | 132 | 66 | 33 |
| CRC block (6 bytes) | 24 | 12 | 6 |

Key details in the figures:

- **Header, last half-clock:** reads → the controller drives SDA[0] high (and parks the
  upper lanes) so the target can start Park1. Writes → it drives all used lanes high.
  CTRL[4] is high for v1.2 framing, low for v1.1.1.
- **Target taking SCL** (marked window in the Transition byte): the controller releases
  SCL while SDA[0] is High-Z; the target pulls SDA[0] low **and then** makes the falling
  edge. If it doesn't within tBT_HO, the controller takes back.
- **Data block:** if delayed or terminated, no data bytes follow the Transition_Control
  byte. On termination the sender keeps SDA[0] low for the rest (it's the start of the CRC
  block's Control byte, bit 0 = 0).
- **CRC block:** with target-driven SCL, the handoff happens at the High-Z of SDA[0] in
  Transition_Verify, and the controller drives the next falling edge (C21 single, C11 dual,
  C6 quad); then straight to Restart or Exit.

#### 6.4.3.7 Transfer flow control

**Unlike HDR-DDR, BT flow control is always on.** No ENDXFER setup is needed: every target
must handle Transition, Transition_Control and Transition_Verify from the start.

##### 6.4.3.7.1 Controller clock stalling

The controller may hold SCL **low**:

- after the last falling edge of the header's **Control** byte, before the Transition byte;
- after the last falling edge of a **Transition_Control** byte, before data byte 0, but
  **not** if the receiver just terminated (bit 1 pulled low).

**No stalling when the target drives SCL**: the target uses Data Block Delay instead. **No
stalling in the CRC block**: nobody should need extra time to compute or compare a CRC.

##### 6.4.3.7.2 Transfer flow control during write transfers

What a target can do during a write:

1. **Decline** in the header Transition byte → the controller retries, does something
   else, or exits.
2. **Accept** → data blocks → CRC → **verify (pull low)** → Restart.
3. **Terminate** in a Transition_Control byte → **the controller sends the CRC block next**
   → verify → Restart or Exit.
4. Accept everything but **leave verify high** (CRC mismatch or other error) → the
   controller knows to resend.

##### 6.4.3.7.3 Target flow control during read transfers

1. **Decline** the read in the header Transition byte.
2. **Accept** and send all blocks → CRC → the controller verifies.
3. The **controller terminates** in a Transition_Control byte → **the target sends the CRC
   block next** → the controller verifies (or flags a mismatch).
4. **Delay** (if permitted by Transition bit 2 = 0): Delay bytes `D!` before or between
   blocks. Eventually real blocks, or a last block once the delay limit is used up; or the
   controller terminates.

> **RTL architecture for an HDR-BT endpoint.** (1) A lane (de)serialiser that turns
> 1/2/4 lanes × 2 edges into a byte stream, with a **separate "transition" path** that
> knows the swizzle and exposes bit 1 (the vote) early. (2) A block FSM: HDR → DATA* →
> CRC, with delay and terminate edges. (3) A CRC-16/32 engine fed by the byte stream with
> the inclusion rules above (skip header, delay bytes and CRC control; include
> Transition_Control as seen on the wire). (4) An SCL-ownership FSM for target-driven reads
> (tBT_HO and tBT_FREQ timeouts on the controller side). Each piece can be verified on its
> own against the spec's single-byte CRC vectors and the transition-byte values above.

## Check yourself

1. In quad lane, which bits of a Transition_Control byte does the receiver have **before**
   it must decide whether to pull SDA[0] low? Why does that make Data Block Delay simpler
   to react to in quad?
2. A write is terminated by the target in the second data block. Exactly which bytes go
   into the CRC?
3. Why is "Read from 7E" a safe end-of-modality marker?
4. A target can't drive SCL but receives a header with Control bit 2 = 1. What happens,
   and what should the controller do next?
