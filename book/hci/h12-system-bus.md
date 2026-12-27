# H12 · System bus implementations

MIPI I3C HCI v1.2 §9 and informative Annex A. How the same register model is put on
**PCI/PCIe**, **USB** and **AMBA (AHB/APB)**, what each bus allows and rules out (DMA mode
above all), and the two implementation notes in Annex A: how HCI relates to **TCRI**, and
**rate throttling** to protect FIFOs. This is the chapter that connects the HCI register map to
an actual SoC or a plug-in card.

## 9 System Bus Implementations

Everything in H1–H11 is **bus-agnostic**: registers, queues, rings, descriptors. Section 9
says what the **system bus** must provide for that model to work, and gives specifics for
three common buses.

## 9.1 System Bus Requirements

The bus decides which HCI features are possible. Some features (DMA mode in particular)
simply don't map onto some buses.

**Mandatory**, for any HCI implementation:

1. **Discovery and configuration.** The host can find the controller on the bus, configure
   its interface so it can be reached, and enumerate its capabilities.
2. **Register access.** The host can read and write HCI registers by register address.

**Optional**, but their presence decides which features you can offer and how transfers,
interrupts and IBI notifications work:

| Optional capability | What it enables | Notes |
|---|---|---|
| **Device-initiated access to host memory** (DMA / bus mastering) | **DMA mode** (rings), memory-resident **Device Context** (DAT/DCT), Scheduled Commands **HT3** | The controller's **Memory Access Engine** issues requests, and its **Memory Access Interface** (Figure 3, H1) routes them to driver-configured regions. The **system side** must accept device-initiated requests too: the bus controller and any hub, router or switch in the path. |
| **Interrupts**: polled, or pushed by the device | completion and IBI notification without busy-waiting | PCI: INTx/MSI/MSI-X. USB: interrupt endpoint (polled by the host controller). AMBA: an interrupt wire. |
| **Bus-specific requests** to reach special features | e.g. USB class-specific control requests | – |
| **Several HCI instances** in one controller | several I3C buses | either **one** register map with the **Multi-Bus Instance** extended capability (§7.7.4), **or** **separate** register maps reached by bus-specific means (separate functions, separate interfaces) |

So the matrix is:

| Bus | PIO mode | DMA mode | DAT/DCT in host memory | Multi-bus |
|---|---|---|---|---|
| PCI/PCIe | yes (MMIO) | **yes** (bus mastering) | yes | Multi-Bus ext cap **or** multiple functions |
| USB | via requests, or a class-defined alternative | **no** | no (local context, reached by requests) | **one interface per bus**; the Multi-Bus ext cap is **not recommended** |
| AMBA AHB/APB | yes (subordinate port) | yes, **if** there's a manager port / DMA engine | yes, with a DMA engine | either |

## 9.2 Implementation Specifics

Details for three common bus families.

### 9.2.1 PCI and PCI-Compatible Buses

"**PCI-compatible**" means any bus that is **logically** PCI-compatible, which in practice means
**PCIe**. The spec covers the software-visible view only, no electricals.

**Two ways to interact:**

- **PIO mode over MMIO.** Small host-initiated reads and writes go to the Command Queue Port,
  Response Queue Port, data ports and IBI port. Interrupts come as **INTx, MSI or MSI-X**.
- **DMA mode with bus mastering.** The controller's DMA engines do **upstream** reads and
  writes to host memory without software involvement. With a **Ring Controller**, transfers
  are processed as a pipelined stream.

An implementation may offer PIO, DMA, or both.

**Rules for every PCI-compatible I3C controller:**

- Configuration and enumeration use **PCI configuration space** (9.2.1.1).
- Registers are reached with **memory read/write** requests. Because PCI has **byte
  enables**, ordinary registers may be accessed as bytes, words or DWORDs.
- **Mailbox registers** (queue/FIFO/buffer ports that **produce or consume** entries, such as
  the PIO queue ports of §7.5) accept **only full DWORD** accesses: all four byte enables set.
  Anything else is **not supported** and should be **dropped or rejected as an Unsupported
  Request**.
- DAT/DCT can be in the register map **or** in driver memory (which needs the Memory Access
  Engine).
- Interrupts use a supported PCI-compatible method.

> **Why the DWORD-only rule.** Reading a port **pops** an entry and writing one **pushes** an
> entry. If a byte access counted, a driver doing `readb` four times would pop four entries
> and get one byte of each. If it didn't count, which byte would trigger the pop? The only
> safe definition is "only a full DWORD access has the side effect". In RTL, gate the
> push/pop strobe on `byte_en == 4'b1111` and return a UR/SLVERR (or drop the write) otherwise.
> A compiler can split a 32-bit access, so drivers use `readl`/`writel` (or `ioread32`).

**If PIO is supported:** the PIO registers (§7.5) are implemented.

**If DMA is supported:**

- If PIO is **also** supported, the PIO registers **must be blocked** from access while DMA mode
  is selected. (So a stray PIO access can't corrupt the ring state. This is the bus-level face
  of MODE_SELECTOR.)
- The **Ring Headers** registers are implemented, with **≥ 1 Ring Bundle**.
- A **Ring Controller** uses the Memory Access Engine to run the enabled rings, and the Memory
  Access Interface issues the reads and writes to the addresses in the Transfer Descriptors.

**Function identity.** The I3C controller can be a PCI device's **only** function or one of
**several**. In a multi-function device it **shall** have its own Bus/Device/Function number so
the OS can bind **its own driver** to it. (Intel PCH parts, for example, expose I3C as its own
function next to other serial IO.)

**PCIe extras:** root port configuration, and any switches between the root port and the
device, may need attention. That's outside HCI's scope.

#### 9.2.1.1 PCI* Configuration Registers

**Class code** that identifies an MIPI I3C HCI (per PCI-SIG):

| Field | Value | Meaning |
|---|---|---|
| Base Class | **0x0C** | Serial Bus Controller |
| Sub Class | **0x0A** | MIPI I3C |
| Programming Interface | **0x00** | MIPI I3C HCI |

So the 24-bit class code is **0x0C0A00**. A generic OS driver binds on this class code without
a vendor/device ID list; this is how Linux's `mipi-i3c-hci-pci` and ACPI/PCI glue find
controllers.

**BAR0.** The HCI registers are decoded in **memory-mapped BAR0**:

- They're reachable once the config registers enable **Memory Space** decode (and **Bus
  Master** enable, for DMA).
- The interface logic must make sure BIOS/firmware **enumerates** it properly: BAR0 gets an
  address range, and any upstream root ports, bridges or switches are set up to route that
  range to the device.
- **32-bit or 64-bit** BAR addressing, as the implementer chooses.
- **All** HCI registers are in BAR0, with the **first bus instance at offset 0x0**, and every
  register offset (including extended capabilities, ring headers, DAT/DCT, PIO) must **fit in
  BAR0's size**.

> **Sizing BAR0.** BAR sizes are powers of two. Add up the highest offset any section
> reaches, the way a driver walks them: DAT/DCT/RING/PIO/EXT_CAPS section offsets plus
> their sizes, plus every instance for multi-bus. Then round up. Being 4 bytes short makes
> the last extended capability unreachable, and the failure is silent.

### 9.2.2 Universal Serial Bus (USB)

A controller can also be a **USB device** (USB 2.0, USB 3.2 or later). The details are in the
**USB-IF USB I3C Device Class Specification** (9.2.2.1).

**The key constraint:** a USB device **can't access host memory** and can't start transactions.
The host's USB controller (EHCI, xHCI) schedules everything. So **every** interaction,
including IBI notifications, is host-initiated.

**What USB offers:**

| USB feature | Used for |
|---|---|
| **Control endpoint EP0** | standard, **class-specific** and vendor-specific requests: configuration, feature enables, register access |
| **Interrupt endpoint** | interrupt / IBI notifications, queued in the device and **polled** by the host controller on a schedule |
| **Bulk endpoints** | big payloads: **512-byte** packets at USB 2.0 High-Speed, **1024-byte** at USB 3.x SuperSpeed. Used to feed PIO queues in bulk, **or** for a higher-level **transaction-based command/response flow** (in effect another operating mode). |

So a USB I3C controller either (A) implements **PIO** through USB requests that do register
reads and writes, or (B) offers **another mechanism** that doesn't use PIO directly (the Device
Class's bulk framing).

**Rules for every USB I3C controller:**

- Enumeration may use USB descriptors, including **at least one I3C-specific descriptor** that
  describes the I3C interface and controller configuration.
- Register access may be through USB requests on an endpoint.
- DAT/DCT are in the register map **or** in an internal **local context** reached only by USB
  requests (possibly on an endpoint dedicated to that).
- Interrupts may be queued in the device and delivered on a polled interrupt endpoint.
- **DMA mode is not supported.** The controller may use DMA **internally** (for its own local
  memory or caches) but **shall not** present that as HCI "DMA mode".

**Vendor or class.** For every descriptor, request, structure and flow, an implementer either
defines its own (vendor-specific) or **follows the Device Class spec**, which refers back to
this HCI spec.

**Composite devices.** The I3C controller can be the only interface or one interface of a
**composite device**. Use the USB framework's descriptor hierarchy so each interface is found
by its own driver.

> **Latency reality.** Interrupt endpoints are polled at most once per (micro)frame: 125 µs at
> High-Speed, 1 ms at Full-Speed. An IBI therefore reaches software **far** later than with
> PCIe MSI. Every round trip of a PIO register access over EP0 costs at least one frame or
> microframe too. That's why the Device Class moves to **bulk-framed command sequences**: queue
> many transfers in one packet and get the responses back in one packet. Design (and test)
> protocols on USB-attached controllers assuming the extra latency.

#### 9.2.2.1 USB Descriptors and Endpoints (Conforming to Device Class)

- **Class identification:** a conforming device declares itself in its **Device Descriptor**,
  or for a composite device in its **Interface Descriptor**, using the Device Class's class
  and subclass codes. A conforming controller **shall** have an Interface Descriptor with
  **bInterfaceClass = 0x3C**.
- **One Interface Descriptor per bus instance**, holding all of that instance's endpoints. It may
  be followed by **class-specific descriptors** that give details and list the supported
  operating modes and parameters.
- **Multiple bus instances:** each gets its own I3C Interface Descriptor with its own interrupt
  and bulk endpoints. Some designs **share** an interrupt endpoint to consolidate
  notifications. Multiple Interface Descriptors **replace** the **Multi-Bus Instance**
  extended capability (§7.7.4), which the Device Class doesn't recommend or support.
- **Bulk mapping:** the host queues sequences of **Transfer Commands** in packets on the
  **Bulk OUT** endpoint. The device runs them on the I3C bus and returns **responses** on
  **Bulk IN**, along with **IBI notifications**. The Device Class defines the packet framing
  and structures.
- **EP0 class-specific requests** turn features on and off, reach other structures, and run
  initialisation and configuration commands.
- **Routing:** the device's endpoint logic **shall** steer every class-specific request to the
  right interface using the request's **wIndex** field (whose low byte is the interface number
  for interface-targeted requests).

### 9.2.3 AMBA Interfaces

The on-chip case: the controller is an SoC peripheral on an Arm **AMBA** interconnect. The spec
recommends:

- **AMBA 5 AHB**, or
- **AMBA 5 APB**.

**Structure:**

- A **subordinate** (target) port that one or more **managers** (CPU, other initiators) use for
  **register access**, including the PIO queue ports if PIO is supported.
- If the controller supports **DMA mode** or **Device Context in memory** reachable on the same
  interconnect, a **DMA engine** (the Memory Access Engine) acting as a **manager**. The
  Memory Access Interface drives memory reads and writes through it, and the engine **may be
  outside** the controller block (a shared SoC DMA).

> **SoC integration notes (from practice, not the spec).**
> - **APB** is the usual choice for a PIO-only controller: simple, low gate count, and enough
>   bandwidth for a ≤ 12.5 MHz SDR bus.
> - For **DMA mode** you need a manager port. AMBA 5 AHB is named, but many real designs use
>   **AXI** for the DMA side, which §9.2.3 doesn't list (it says "should", not "shall").
> - The **DWORD-only mailbox rule** carries over naturally. On APB, use **PSTRB** (APB4+)
>   and respond with **PSLVERR** for a partial-strobe access to a port. On AHB, use
>   **HSIZE** (word) and **HRESP** = ERROR.
> - **Reads with side effects** (port pops) must not happen on speculative or duplicate
>   accesses. Map the region as **Device-nGnRE** or stricter so the CPU never prefetches it.

## Annex A Implementation Guidance (Informative)

### A.1 Relationship to the I3C Transfer Command/Response Interface (TCRI) Specification

The layering, in TCRI terms:

```
 ┌─────────────────────────────────────────────┐
 │ Driver / upper software                     │  ← "Application" side (HCI)
 ├─────────────────────────────────────────────┤
 │ HCI: registers, PIO ports, rings,           │  ← how commands get in and
 │      descriptors, DAT/DCT, interrupts       │    responses get out (HCI only)
 ├─────────────────────────────────────────────┤
 │ TCRI: Transfer Command / Response semantics │  ← what a command means
 ├─────────────────────────────────────────────┤
 │ I3C Bus Controller Logic                    │  ← electrical + protocol
 │ (I3C Basic / I3C ≥ v1.1.1)                  │
 └─────────────────────────────────────────────┘
```

- An HCI controller **contains** I3C Bus Controller Logic **and** implements **TCRI**.
- Everything else HCI defines (the operating modes, the **Transfer Data Port** in PIO, the
  **Transfer Descriptor** in DMA, and the driver above them) is what TCRI calls the
  **Application**.
- **TCRI** owns the processing rules for transfer commands and responses, singly or in
  continuous sequences: the formats (Regular/Immediate/Combo), error codes, short reads,
  retries, TOC sequencing.
- **HCI** owns the **enqueue/dequeue mechanics**.
- To get the **complete** normative requirements, read HCI **together with** TCRI. HCI points to
  the relevant TCRI sections where it can, but a full TCRI read is strongly recommended.
- The bus logic must also meet the electrical and protocol rules of **I3C v1.1.1 or later**.
  Use the latest I3C version plus any errata.

> **Practical consequence.** The field layouts of the three transfer command types, and the
> detailed meaning of most error codes, are **not** in HCI. They're in TCRI §7.1 and §6.4.
> H11 lists them as the Linux driver and TCRI Format 1 use them. Treat TCRI as the authority if
> the two ever disagree.

### A.2 Variable Data Rates and Queue/FIFO Fill Levels

An implementation **may** adjust the **SCL rate or effective data rate** on the fly, within the
I3C limits, to slow a transfer down and keep an internal queue, **TX buffer** or **RX buffer**
from **underrunning or overrunning**.

**Most useful in PIO mode.** A busy host may fall behind feeding TX or draining RX, and slowing
the bus (rather than failing with **OVL, 0x6**) gives it time to catch up.

If you implement it, expose it in a **vendor-defined extended capability** (H10d, IDs 0xC0–0xCF)
with at least:

- an **enable/disable** control;
- **"nearly full"** and **"nearly empty"** thresholds (or similar): the fill levels at which the
  bus logic starts **ramping down** from the current rate to a lower one, before an overrun or
  underrun can happen at the programmed rate.

> **How you actually slow the bus.** Under the I3C rules:
> - **SDR, controller writing:** stretch SCL **low** between bits or bytes. SDR allows a
>   variable clock, and targets must tolerate any period above the minimum.
> - **Controller reading:** the controller owns SCL, so it can likewise space out read bits.
> - **HDR-DDR:** keep a steady rate *within* a word and slow down only *between* words, if at
>   all, because DDR timing is tighter.
>
> Some modes and targets don't allow this, for example a target that times out on a long SCL
> low, or an I2C device whose bus timeout trips. So document what's safe, and make the
> thresholds conservative. This works much like **clock stalling** (Basic §6.10 F009, B21), but
> started by the controller's FIFO state instead of a target's needs.

## Check yourself

1. Which two system bus capabilities are mandatory for any HCI, and which optional one is the
   gatekeeper for DMA mode?
2. A driver does `readb()` on RESPONSE_QUEUE_PORT over PCIe. What should happen, and why?
3. What PCI class code does an HCI controller report, and in which BAR are the registers?
4. Why can't a USB I3C controller offer HCI DMA mode, even if it has a DMA engine inside?
5. How does a USB device with two I3C buses expose them, and which HCI structure does that
   replace?
6. On APB, how would you implement the "DWORD-only mailbox" rule?
7. Which spec, HCI or TCRI, defines the bit layout of a Regular Transfer Command, and which
   defines the Address Assignment Command?
8. Your PIO driver sometimes gets error 0x6 on long reads under heavy system load. What Annex A
   feature would help, and what controls should it expose?

### Answers

1. Mandatory: **discovery/configuration/enumeration** and **register read/write access**.
   DMA mode needs **device-initiated access to host memory** (bus mastering).
2. It's a **partial access to a mailbox register**: not supported. It should be **dropped or
   rejected** (Unsupported Request) and **must not pop** an entry. Use `readl()`.
3. **0x0C0A00** (Base 0x0C serial bus, Sub 0x0A MIPI I3C, ProgIF 0x00 HCI). The registers are
   in **BAR0**, starting at offset 0 for the first bus instance.
4. USB devices **can't start transactions or reach host memory**. The host controller
   schedules everything. Internal DMA to local memory is allowed but **must not** be presented
   as HCI DMA mode.
5. **One I3C Interface Descriptor per bus** (with its own endpoints, or a shared interrupt
   endpoint). It replaces the **Multi-Bus Instance** extended capability (§7.7.4).
6. Allow push/pop only when **PSTRB = 4'b1111** for writes (and for reads, only on a full word
   access); otherwise assert **PSLVERR** and don't touch the FIFO.
7. **TCRI** (§7.1.2.2) for Regular; **HCI** (§8.4.1) for Address Assignment.
8. **Variable data rate throttling** driven by FIFO fill levels, in a vendor extended
   capability with **enable/disable** and **nearly-full / nearly-empty thresholds**.
