# B16 · HDR-DDR mode (F001)

I3C Basic v1.2 §6.2. HDR-DDR is the HDR mode most commonly implemented: it is the SDR
wiring with data moving on **both** SCL edges. This chapter covers the word formats,
preambles and parity, CCC framing, the flow-control handshakes edge by edge (ACK/NACK,
early termination with and without CRC), clock stalling, error detection and the CRC-5.

## 6.2 F001: HDR-DDR Mode

| Field | Value |
|---|---|
| Feature ID | F001 |
| Version | 1, last updated in I3C v1.2 |
| Incompatible with | none |
| In I3C Basic | **yes** |

### 6.2.1 Scope and purpose (informative)

A device that implements F001 must implement every *shall* in §6.2.3, may implement any
mix of the *may*s, and is recommended to follow the *should*s.

### 6.2.2 Technical overview (informative)

SCL is still the clock and only the controller drives it. But SDA changes **after every
SCL edge**, rising and falling, which doubles the bits per clock. In SDR, an SDA change
while SCL is high would be a START or STOP, so this has to be a separate (HDR) mode where
SDR-only devices are told to ignore the bus.

- **Enter** with ENTHDR0 (0x20), **leave** with the HDR Exit Pattern + STOP, and
  **separate messages** with the HDR Restart Pattern (B15).
- Every message starts with a **Command Word**, which only the controller sends.
- Then **one or more Data Words**: from the controller (write) or the target (read). At
  least one is required unless the target NACKs.
- Then a **CRC Word** (sometimes omitted after an early termination, depending on how
  ENDXFER configured it).

A typical frame: `S/Sr · 7E/W · ACK · ENTHDR0 · T` → `CMD · DATA… · CRC` → `Restart`
→ `CMD · DATA… · CRC` → `Exit Pattern · P`.

### 6.2.3 Technical specification

#### 6.2.3.1 HDR-DDR signaling

- Same signalling as SDR (push-pull data, open-drain-class pull-up during handoffs), but
  SDA changes after each SCL edge.
- The controller drives SCL and all Command Words. Data comes from whichever side the
  command's direction says. Turnaround is defined in 6.2.3.4.
- **Entry:** after ENTHDR0's T-bit, **the SCL falling edge of C9 starts HDR-DDR**. The
  controller drives SDA during the following SCL low, and **the first DDR bit is sampled
  on the next SCL rising edge**.

#### 6.2.3.2 HDR-DDR structured protocol elements

Data moves in **words**. A word is a **2-bit preamble + 16 payload bits + 2 parity bits =
20 bits = 10 SCL clocks** (C1…C10), except the CRC Word, which is shorter.

The preamble does four jobs:

1. says **what kind of word follows** (Command, Data or CRC);
2. lets the controller **end a read** and see whether the target is **willing to answer**
   a read;
3. lets a target **NACK a write** before the first data word (if ENDXFER enabled it);
4. lets a target **ask to stop a write** between data words (if enabled).

**The four word types:**

| Word | Preamble | Payload | Parity | Notes |
|---|---|---|---|---|
| **Command** | `01` | [15] R/W, [14:8] command code, [7:1] target address, [0] parity adjust | PA1 PA0 | only after ENTHDR0 or a Restart |
| **Data** | `10` or `11` | [15:8] first byte, [7:0] second byte | PA1 PA0 | only after a Command or another Data word |
| **CRC** | `01` | [15:12] token **0xC**, [11:7] CRC-5, [6] setup bit **1**; bits 5:0 not clocked | none | only after the last Data word; then Restart or Exit |
| **Reserved** | `01` | [15:12] token 0xD/0xE/0xF, [11:0] reserved | PA1 PA0 | future use |
| (special) | `00` | – | – | reserved for special uses |

**Parity** is interleaved, so that adjacent-bit errors (the usual result of an edge
glitch) are caught:

- **PA1** = XOR of the **odd-index** payload bits D15, D13 … D1;
- **PA0** = XOR of the **even-index** payload bits D14 … D0, **inverted** (XOR 1).

**CRC Word details:** after the preamble, 4 token bits + 5 CRC bits + 1 setup bit = 10
data edges. With the preamble that is 12 edges = **6 SCL clocks**. The setup bit is a 1,
sampled at the last falling edge. After that falling edge SDA must stay **high for at
least tDIG_H** (the controller's open-drain-class pull-up, with the target in High-Z) so
the next thing can be a Restart or Exit Pattern. There's no parity on a CRC Word: the
0xC token plus position checking does that job.

**What the preamble means depends on context** (rows = what just happened; the word
"drives" means actively pulls the second bit low):

| Context | `01` | `10` | `11` |
|---|---|---|---|
| After ENTHDR0 / Restart | Command word | – | – |
| After a **Read** command | – | **target ACK**, data follows (target pulled PRE0 low) | **target NACK**, aborted (nobody pulled) |
| After a **Read** data word | CRC word follows (target sends PRE1=0: normal end) | **controller aborts**, target yields (controller pulled PRE0 low) | data follows (controller left PRE0 alone) |
| After a **Write** command | – | **target ACK**, data follows | **target NACK**, aborted |
| After a **Write** data word | CRC word follows (controller's normal end) | **target requests END**, controller complies | data follows |

Notice the pattern. **PRE1 is always driven by the current data sender. PRE0 is the
"other side's" vote**: it's left on the controller's pull-up so that either party can
pull it low. Low means stop (or, after a command, ACK).

**Composite transfers:**

- **Read:** Command → ≥1 data words from the target → CRC word from the target. If the
  controller ends the read early, whether the target still sends the CRC depends on the
  ENDXFER configuration.
- **NACKed read:** Command, then nobody pulls PRE0 low on the first data word.
- **Write:** Command → ≥1 data words from the controller → CRC. If the target ends it
  early, whether the CRC follows depends on ENDXFER.
- **NACKed write:** Command, then the target doesn't pull PRE0 low (only possible if
  write ACK/NACK was enabled).

**Throughput:** 20 bits per word on 10 clocks, so 20 Mbit/s raw at 10 MHz (25 at 12.5 MHz).
16 of the 20 bits are payload, so **16 Mbit/s** of payload at 10 MHz (20 at 12.5 MHz).
That's about 1.8× SDR's 8 payload bits per 9 clocks. CRC, command word and Restart
overheads come on top.

**CRC → Restart/Exit handoff, write direction:** the controller has driven everything, so
it just finishes the setup bit high and makes the pattern. The target stays in High-Z.

**CRC → Restart/Exit handoff, read direction** (the target drove the CRC). This is an
overlap handoff like the SDR ones:

1. the target drives data and CRC, while the controller is High-Z;
2. the target drives the setup bit (bit 6) **high**;
3. the controller enables its open-drain-class pull-up from the **rising** edge of the
   last CRC clock;
4. the controller starts **actively driving high from the falling edge** of that clock,
   so both sides drive high in parallel (no conflict);
5. the target releases tSCO after that falling edge;
6. at least tDIG_H after the falling edge, the controller may make the first SDA fall of
   the Restart or Exit Pattern.

Result: SDA never floats and is never fought over.

#### 6.2.3.3 HDR-DDR Command Coding

| Bit | Field | Meaning |
|---|---|---|
| 15 | R/W | 1 = read (target → controller), 0 = write |
| 14:8 | command code | 7 bits: 128 write and 128 read commands |
| 7:1 | target address | the SDR dynamic address |
| 0 | **parity adjust** | chosen so that **PA0 = 1** |

Why force PA0 = 1? PA0 is the last bit before the turnaround. If the controller always
ends a command with SDA high, it can switch to its open-drain-class pull-up for the
preamble **without SDA moving**, and the target's ACK is a clean high-to-low pull. To make
it so, set bit 0 = XOR of bits 14, 12, 10, 8, 6, 4, 2.

Looked at as a byte, **[15:8] = 0x00–0x7F are writes and 0x80–0xFF are reads**, all
free for vendor or class use. No command meanings are standardised by I3C itself (other
than the CCC framing below).

**Worked example (my own numbers):** a write, command 0x05, to address 0x52:
`0_0000101_1010010_x`, so x = 1 and the word is **0x05A5**. PA1 = 0, PA0 = 1 ✓.

**Signal entry, after ENTHDR0** (Fig. 109): the T-bit's SCL pulse ends with its falling
edge; during that SCL low the controller sets SDA for PRE1 (= 0) using push-pull timing.
PRE1 is sampled at the next rise, PRE0 (= 1) at the next fall, then C.7, and so on.

**Signal entry, after a Restart** (Fig. 110): the SCL rise that validates the Restart is
followed by a falling edge, forming a pulse that looks just like the T-bit's. SDA
changes are ignored until the next rise. In the low after that pulse, the controller
sets up PRE1. From there on the waveform is identical to the ENTHDR0 case.

> **RTL note.** Build one "word engine" that both entry paths feed. The only difference
> is what starts it (C9 fall or Restart pulse fall). Sample on **both** edges with two
> registers (`d_rise`, `d_fall`) and assemble pairs on the falling edge. That's exactly
> how the spec's 2-bit CRC equation is shaped.

##### 6.2.3.3.1 CCC transmission in HDR-DDR mode

HDR-DDR's concrete version of the generic HDR CCC flow (B15 §6.1.3):

**Broadcast CCC:**

1. **Indicator Word** (a Command Word): W, [14:8] reserved, **[7:1] = 7E**, bit 0 makes
   PA0 = 1 → all CCC-capable targets ACK.
2. **CCC Command Word** (a *Data Word*): [15:8] = CCC code, [7:0] = defining byte, or
   0x00 if none.
3. Optional CCC Data Words.
4. CRC Word.

**Direct CCC:**

1. Indicator Word, CCC Command Word (direct code + DB), **CRC** (ends the indicator part).
2. Restart → **Selector Word**: W or R, [7:1] = dynamic address (or group address,
   writes only), bit 0 → PA0 = 1.
3. Write segment: Data Words (padding if the CCC has no data), CRC. Read segment: the
   target turns the bus around, sends Data Words and a CRC, then parks and hands back.
4. Repeat 2–3 for more targets, then an end procedure.

###### 6.2.3.3.1.1 HDR-DDR CCC header block

The header block always **starts with a Command Word**. Every CCC-capable target must ACK
a header Command Word addressed to it (unless a particular use says otherwise), so bit 0
must make PA0 = 1. Three kinds:

- **Indicator** (start of any CCC): Command Word to 7E (bit 15 = 0, bits 14:8 reserved and
  ignored by targets), followed by the CCC Command Word (Data Word format: code + DB).
- **Selector** (start of a direct segment): Command Word with bit 15 = W/R and [7:1] = the
  dynamic address, or a group address for writes. ACK is always required, so it supports
  both ACK/NACK and the turnaround for reads.
- **Generic** (neither of those, e.g. for end procedures).

###### 6.2.3.3.1.2 HDR-DDR CCC data block

- Broadcast: an ordinary Data Word (2 bytes), always **on SDA[0] in 1-lane form**, so
  every DDR-capable target can understand it whatever its multi-lane configuration.
- Direct: same structure (1-lane).
- **Odd byte count:** pad with one 0x00 byte; the receiver discards it.
- Multi-lane HDR-DDR isn't in Basic. The 1-lane rule keeps Basic devices compatible with
  full-I3C targets that use ML.

###### 6.2.3.3.1.3 HDR-DDR CRC block

The termination marker is the ordinary **CRC Word**:

- after broadcast data: one CRC Word from the controller, 1-lane;
- after the CCC Command Word of a direct CCC: one CRC Word, 1-lane;
- after a read or write segment: one CRC Word.

It's included with all common flow elements, and always uses the same coding as the data
block before it.

###### 6.2.3.3.1.4 HDR-DDR CCC indicator word and header ACK

Targets that support CCCs in HDR-DDR **ACK the Indicator Word** (and other header Command
Words to 7E) the normal write-ACK way (6.2.3.4.1). They do so when they see a Command Word
addressed to **7E with PA0 = 1 and correct parity**. This applies to broadcast and direct
flows alike, and to header Command Words used for end procedures.

If **no target ACKs**, the controller **shall** run a valid end procedure, and may then
recover (e.g. exit HDR and resend the CCC in SDR).

###### 6.2.3.3.1.5 HDR-DDR Direct CCC write segment

- Selector Word (W, address or group), then Data Words as the CCC needs.
- The target decides **at once on the selector**, using the **cached code + DB** from the
  CCC Command Word: ACK (accept) or no response (reject), with the normal write flow
  control (6.2.3.4.1).
- **No data in the CCC definition?** The controller still sends **one Data Word of
  padding (0x0000)**: HDR-DDR writes need at least one data word. The target discards it.
- Rejected → Restart and another segment, or an end procedure. For a **group** address
  the controller only sees a rejection if **no** member accepts.
- Accepted → data, then CRC. Then Restart + next segment, or an end procedure.

###### 6.2.3.3.1.6 HDR-DDR Direct CCC read segment

- Selector Word (R, dynamic address; never a group), then turnaround.
- The target either accepts by sending Data Words or rejects by not answering the
  turnaround (6.2.3.4.2).
- Accepted: the controller yields the bus; the target sends data, then a CRC, then yields
  back.
- Then Restart + segment, or an end procedure.

###### 6.2.3.3.1.7 HDR-DDR CCC end procedures

| Option | Sequence | Result |
|---|---|---|
| **1** | Restart → **new Indicator** (Command Word to 7E, ACKed) → CCC Command Word with the new code + DB → … | stay in CCC modality with a new CCC |
| **2** | Restart → Command Word to 7E (ACKed; neither indicator nor selector in *meaning*) → **Data Word 0x1F00** (dummy CCC 0x1F, low byte 0) → CRC Word → **Restart** (back to normal DDR transfers) or **Exit** (back to SDR) | modality ends |
| **3** | Exit Pattern | modality and HDR-DDR both end |

In option 2, "7E Command Word + Data Word with 0x1F" is distinct from any valid CCC flow,
and targets must treat it as the end of the CCC modality. The 0x1F Data Word is **not** a
CCC Command Word.

> **Spec nuance.** For option 2 the text says the CRC is computed over "the preceding
> Data Word". The general CRC rule (6.2.3.6) says CRC covers the Command Word **and**
> all Data Words of the message. Both readings appear in the spec. A tolerant target
> should not reject the end procedure on CRC alone; a controller should follow
> 6.2.3.6 (include the Command Word), which is what every other message does. Clarify
> this with your interop partners.

#### 6.2.3.4 HDR-DDR flow control elements

Flow control is configured with **ENDXFER** (4.3.7.3.22; B9). These procedures appeared
in I3C v1.1. Targets claiming **v1.1+ (or Basic v1.1.1+) with HDR-DDR must support all of
them**, but v1.0 targets may not. So the controller must find out what each target does
and enable things explicitly.

**Default (not enabled):**

- the target **must absorb every Data Word** of a write, even for a command it doesn't
  support (it just drops the data);
- with write ACK/NACK disabled, **the controller owns both preamble bits** of writes;
- the target **may NACK a read**;
- the controller may end a read early, but the **target must then always send the CRC**;
- the target **must not** end a write.

**Enabled with ENDXFER 0xF7:**

- write **NACK** allowed if bit 4 = 0 in the 0xF7 data byte (via "ignoring the write
  command");
- reads: either side may end or continue per 6.2.3.4.5; whether a CRC follows a
  controller-ended read depends on the configuration;
- writes: the target may ask to end per 6.2.3.4.6 if bit 5 = 0; whether the controller
  sends a CRC afterwards depends on the configuration;
- a target that supports write abort reports **GETCAP2 bit 6 = 1**.

##### 6.2.3.4.1 Command to write data to target

The target either accepts data words or ignores the command. That choice sets the first
data word's preamble value.

###### 6.2.3.4.1.1 Accepting the write command

The target **pulls SDA low while SCL is high on C1** (the first clock of the first data
word), so PRE0 = 0. Edge by edge:

1. The controller has made PA0 = 1 (bit 0), stops active drive, and enables its
   open-drain-class pull-up. SDA stays high.
2. PRE1 is sampled 1 at C1's rise.
3. tSCO after C1's rise, **the target drives SDA low**.
4. The controller samples PRE0 = 0 at C1's fall (ACK), turns off the pull-up, and
   **drives low itself, in parallel**.
5. tSCO after C1's fall, the target releases to High-Z.
6. After a suitable delay the controller drives D0.7.

Then data continues and finishes with the CRC.

> This is the same "overlap low" trick as SDR's ACK→write handoff (B3 §4.3.2.3.1):
> both sides drive low during the hand-over, so the line never floats or fights.

###### 6.2.3.4.1.2 Ignoring the write command

The target leaves SDA high through C1's fall (PRE0 = 1). **Only allowed if ENDXFER
enabled write ACK/NACK.** Reasons: not present, unsupported command, not ready.
Sequence: the controller makes PA0 = 1 and enables the pull-up; PRE1 = 1; PRE0 = 1 →
**non-responsive**; the controller starts a Restart or Exit.

##### 6.2.3.4.2 Command to read data from target

The target returns data or ignores the command. **The bus turns around on the `10`
preamble** before the first data word.

###### 6.2.3.4.2.1 Accepting the read command

1. The controller has made PA0 = 1, stops driving, and enables the pull-up.
2. PRE1 = 1 at C1's rise.
3. tSCO after the rise, **the target drives low**.
4. The controller sees PRE0 = 0 at the fall (ACK), turns off its pull-up and goes
   **High-Z**.
5. tSCO after C1's fall, **the target drives D0.7**, and from now on it owns SDA.

###### 6.2.3.4.2.2 Ignoring the read command

The target leaves SDA high through C1's fall. PRE0 = 1 → non-responsive; the controller
ends with a Restart or Exit. (Unlike writes, **reads can always be NACKed**, enabled or
not.)

##### 6.2.3.4.3 End of a complete data frame transfer

Lengths are usually a contract set by the command code, but DDR allows variable length.

- **Write:** the target knows the data is done when it sees a **CRC Word followed by a
  Restart or Exit**. It can't know in advance, so a target must treat each `01` preamble
  after data as "CRC coming".
- **Read:** the target sends the CRC Word, **parks SDA high on the bit after the 5-bit
  CRC** (the setup bit), then goes High-Z. The controller sees the CRC, expects the
  parked 1, makes sure SCL is low, and makes the Restart or Exit once the target has
  released.

(The spec's cross-references in this subsection point to the wrong subsection numbers:
the controller's read termination is 6.2.3.4.5 and the target's write termination is
6.2.3.4.6.)

##### 6.2.3.4.4 HDR-DDR early transfer termination set-up

Why: the controller may urgently need the bus back during a long read; a target's buffer
may overflow during a write.

Mechanism: **PRE1 is always 1, sampled on the rise; PRE0 is sampled on the fall of the
same SCL pulse. PRE0 = 0 means terminate; 1 means continue.**

Whether a CRC follows termination is configurable, because some designs can't produce
the CRC of a message cut short in time. To make sure the two sides never both drive, the
choice is agreed beforehand with an acknowledged ENDXFER handshake:

**ENDXFER 0xF7 data byte (HDR-DDR):**

| Bits | Meaning |
|---|---|
| [7:6] | CRC after early termination: **11 = no CRC Word**, **01 = CRC Word follows** (CRC-5), others reserved |
| [5] | **0 = enable** write early-termination request (by target) |
| [4] | **0 = enable** ACK/NACK for write commands |
| [3:0] | reserved |

(Note the **active-low enables**: writing 0 to bit 4 or 5 turns the feature *on*.)

**The set-up dance** (Fig. 118):

1. Controller: is the target v1.1+? If not, use only v1.0 flow control (none of this).
2. **ENDXFER 0xF7 + byte** (broadcast or direct write).
3. **Direct read ENDXFER 0xF7** to each recipient (reads can't go to group addresses);
   each returns its **active** byte. Mismatch → repeat step 2.
4. **ENDXFER 0xAA** (broadcast or direct write; the data byte for direct is also
   **0xAA**, reusing the sub-command value as an error check).
5. **Direct read ENDXFER 0xAA** to each: returns its active 0xF7 byte. Correct → use the
   new method; wrong → abort or redo.
6. A new 0xF7 at any time restarts set-up and overwrites the old one.

This is a two-phase commit: stage (F7), verify, commit (AA), verify. That's why a target
needs **staged and active** copies of this register.

##### 6.2.3.4.5 Controller ends or continues the read transfer

Continuing gives the next data word's `11` preamble. Ending is in effect `10` then a
Restart or Exit (plus the CRC if configured). The first 7 steps of both ending variants
are the same.

###### 6.2.3.4.5.1 Ending the read transfer without CRC word

The controller pulls SDA low while SCL is high on C1:

1. After PA0, the **target drives PRE1 = 1**.
2. The controller raises C1 and enables its pull-up.
3. tSCO after the rise, the target **releases** (High-Z).
4. After more than the target's tSCO, the **controller drives SDA low**. A half SCL
   period, or a full one, is an easy safe delay. The result looks like an SCL-high SDA
   fall (a Repeated START). That's harmless: on a mixed bus it's always followed by an
   Exit + STOP, and the SCL pulse is longer than the 50 ns I²C spike filter.
5. After a similar delay, the controller lowers SCL (C1's fall).
6. The target sees PRE0 = 0: **end of read**. It stays High-Z.
7. After a similar delay the controller drives SDA high (SCL low, SDA high, target
   High-Z), ready for Restart or Exit.

###### 6.2.3.4.5.2 Ending the read transfer with CRC word

Steps 1–7 as above, then the CRC is a **cooperative** word:

8. The controller raises CLK_CRC1 with SDA high → token bit 1 = 1.
9. Falling edge, SDA still high (controller) → bit 2 = 1.
10. The controller drives low.
11. Rise of CLK_CRC2 → bit 3 = 0 (controller).
12. tSCO later the **target also drives low**, in parallel.
13. The controller lowers CLK_CRC2 and **releases** SDA.
14. Bit 4 = 0 (now from the target).
15. The target then drives the **CRC-5** bits. It has had almost two SCL clocks of
    warning to finish calculating the CRC.

The controller provides the token's "11" and the first "0"; the target takes over during
the second "0". That's an overlap-low handoff hidden inside the 0xC token. It's the
reason the token is 0xC.

###### 6.2.3.4.5.3 Continuing the read transfer

1. After PA0 the target drives PRE1 = 1.
2. The controller raises C1 and enables its pull-up.
3. tSCO after the rise, the target releases.
4. At C1's fall SDA is high (PRE0 = 1) → **continue**.
5. tSCO after that, the target drives D0.7.
6. After a delay of at least the target's tSCO (C2's rise is a safe moment), the
   controller turns off its pull-up and goes High-Z.
7. The target continues with D0.6 and so on.

The controller's pull-up keeps PRE0 high, so the target's release and re-drive never
leave SDA floating.

##### 6.2.3.4.6 Target ends or continues the write transfer

The target's decision sets the next data word's preamble. The two ending variants share
their first 6 steps. Whether the controller sends a CRC is fixed by the ENDXFER
agreement.

###### 6.2.3.4.6.1 Ending the write transfer without CRC word

1. After PA0 the controller drives PRE1 = 1.
2. It raises C1, **stops driving**, and enables its pull-up.
3. tSCO later, the **target drives low**.
4. At C1's fall the controller sees PRE0 = 0 and **drives low too**, in parallel.
5. tSCO later the target releases.
6. After a suitable delay (e.g. half an SCL period) the controller drives SDA high.
7. SCL low, SDA high, target fully High-Z → Restart or Exit.

###### 6.2.3.4.6.2 Ending the write transfer with CRC word

Steps 1–5 as above, then:

6. after a delay, the controller drives SDA high;
7. CLK_CRC1 rise → token bit = 1;
8. fall → 1;
9. the controller drives low;
10. CLK_CRC2 rise → 0;
11. fall → 0;
12. the controller drives the CRC-5.

(The spec's step text says the fourth bit comes from "the target drove SDA low". In the
write case the controller is the one driving low at that point; the target has already
released in step 5.)

###### 6.2.3.4.6.3 Continuing the write transfer

1. After PA0 the controller drives PRE1 = 1.
2. It raises C1, stops driving, and enables its pull-up.
3. At C1's fall it sees PRE0 = 1 (target left it alone) → continue, and drives SDA high.
4. After a delay (e.g. half a period) it drives D0.7.
5. It raises C2. The target is fully High-Z.
6. The target registers D0.7…
7. …and D0.6, and so on.

> **Design takeaway.** Every PRE0 is an open-drain vote inside a push-pull stream.
> The controller **always** releases to its pull-up for the duration of PRE0 (C1 high),
> on reads and on writes, whether or not termination is enabled. Then the controller and
> target logic only differ in *who is allowed* to vote.

##### 6.2.3.4.7 Controller clock stalling in HDR-DDR mode

The controller may hold SCL **low** at certain points, either for timing control or for
internal synchronisation (wake-up, FIFO underrun or overflow). The common points:

###### 6.2.3.4.7.1 First data bit following a DDR write command acknowledge

The target's ACK happens during SCL high and it releases during the next low. The
controller may stall **after PRE0** to evaluate the ACK/NACK before driving D0.7.

###### 6.2.3.4.7.2 First token bit following a DDR write early termination by a target

After a target pulls PRE0 low to stop a write, the controller may stall to decide (per
the ENDXFER set-up) whether to send the CRC or go straight to Restart.

###### 6.2.3.4.7.3 Write data transfer, PRE1 of data word or CRC word

On write **underrun**, the controller may stall during the SCL-low period of **PRE1**
between words.

###### 6.2.3.4.7.4 Read data transfer, PRE1 of data word or CRC word

On read **overflow** (nowhere to put the data), the controller may stall during the low
period of **PRE1**, before deciding to continue or terminate.

###### 6.2.3.4.7.5 HDR restart pattern or HDR exit pattern first SDA falling edge generation

The controller may stall SCL low **before the first SDA fall of a Restart or Exit** after
a CRC, or after an early termination (e.g. command or response FIFO not available).

> **Target design rule.** Never use a timeout on SCL low in HDR-DDR. Your sampling
> must be purely edge-based, because the controller may freeze the clock at any of these
> points for as long as it likes.

#### 6.2.3.5 HDR-DDR error detection

Four error types:

1. **Framing:** preambles must be legal for the context (table above). In addition:
   - a **Command Word** comes only right after ENTHDR0 or a Restart, never elsewhere, and
     must not be missing there;
   - a **Data Word** comes only after a Command or Data word;
   - exactly **one CRC Word** follows the last Data Word, and is followed only by
     Restart or Exit;
   - a CRC Word whose first nibble isn't **0xC** should be treated as a framing error.
2. **Parity:** generated and checked on every Command and Data word.
3. **CRC-5:** generated and checked over all payload bits of the message.
4. **NACK on a read:** not normal behaviour (ACK is normal). The controller may treat it
   as a possible framing error.

**Recovery:**

- **A target that detects an error** should just **wait for an Exit or Restart Pattern**.
- **A controller that detects an error in a read** must keep clocking until it has seen
  **19 SCL clocks (38 bits) with SDA high**. That run can't happen in valid data (parity
  and preambles prevent it), so it proves the target has let go. Then it sends Exit or
  Restart. It can use the same approach after a read NACK it suspects is a line error.
- **R/W bit corrupted** (controller writes while target reads): both sides should
  **monitor what they transmit**. A mismatch is an error (except during dynamic address
  arbitration). Both should stop. The target then waits for Exit or Restart; the
  controller sends one and may retry.

#### 6.2.3.6 HDR-DDR CRC-5 algorithm

- Covers the **whole message**: the Command Word's 16 payload bits (R/W, code, address,
  parity-adjust bit) **plus** every Data Word's 16 payload bits. Preambles and parity bits
  are not included.
- **Initial value 0x1F**, polynomial **x⁵ + x² + 1** (the USB token CRC).
- Bits enter **MSB first**, in transmission order.

Why only 5 bits is enough: parity catches runs of 1, 2, 3 or more adjacent errors. Clock
errors that parity misses show up as framing errors (wrong preamble, missing `01` before
the CRC). An error pattern that beats parity needs two errors of the same index parity
in one word, and the CRC still catches those. Even two such pairs in different words
are very unlikely to cancel out. Anything denser means the bus is broken anyway.

**My reference model (1 bit at a time):**

```python
def crc5(words16):           # list of 16-bit payloads, in order
    c = 0x1F
    for w in words16:
        for i in range(15, -1, -1):
            fb = ((w >> i) & 1) ^ (c >> 4)
            c = ((c << 1) & 0x1E) | fb   # shift, feedback into bit 0
            c ^= fb << 2                 # x^2 tap
    return c & 0x1F
```

In hardware, the spec shows the 1-bit form (next = {c3, c2, c1^fb, c0, fb}) and an
**unrolled 2-bit form**, so one update per SCL falling edge handles the rise bit and the
fall bit together. Derive the 2-bit form by applying the 1-bit step twice, and **check
your unrolled equations against the 1-bit model in simulation**; that's where
hand-unrolling bugs hide.

**Worked examples (computed with the model above; parity per 6.2.3.2):**

| Message | Command Word | Data | CRC-5 |
|---|---|---|---|
| write cmd 0x05 → addr 0x52, data 0xA55A | 0x05A5 (PA1 0, PA0 1) | 0xA55A (PA 0,1) | **0x13** |
| CCC end procedure: 7E write, Data 0x1F00 | 0x00FD (PA 1,1) | 0x1F00 (PA 0,0) | **0x17** |
| read cmd 0x83 from addr 0x0A, data 0x1234, 0x5678 | 0x8315 (PA 0,1) | 0x1234 (0,0), 0x5678 (1,0) | **0x0F** |

Use these as golden vectors for your encoder, checker and testbench model.

> **RTL status in this course.** The labs' target doesn't implement HDR-DDR. It
> implements **HDR tolerance** (B12): it ignores the bus until Exit + STOP. Building a
> DDR word engine is the natural next lab: a 2-edge sampler, preamble FSM (table above),
> parity, the CRC-5 vectors above, and the PRE0 open-drain-vote timing.

## Check yourself

1. Why does the Command Word's bit 0 exist? What would go wrong at the turnaround if
   PA0 could be 0?
2. During a read, the controller wants to stop and ENDXFER says "CRC follows". Who
   drives each of the four token bits, and where exactly does SDA ownership change?
3. A target's FIFO fills in the middle of a write, but ENDXFER bit 5 is still 1. What is
   it allowed to do?
4. Why is a run of 38 high bits impossible in valid DDR data?
