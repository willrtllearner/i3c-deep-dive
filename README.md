# I3C Deep Dive v1.2

An interactive engineering learning platform, protocol simulator workbench, and section-by-section specification companion (**635 / 635 sections**) covering **MIPI I3C Basic v1.2** (non-HCI wire protocol), **Non-HCI SystemVerilog RTL architecture**, and **MIPI I3C HCI v1.2** (Host Controller Interface).

**Live Website:** [https://willrtllearner.github.io/i3c-deep-dive/](https://willrtllearner.github.io/i3c-deep-dive/)

## What's Inside

- **Foundations (Basic v1.2):** Bus roles & Legacy I2C categories (`LVR[7:5]`), `tHIGH_INIT` spike-filter wake, **F010** 1.0 V / 100 pF profile, **F009** SDR controller clock stalling, interactive open-drain pull-up (`Rp`) & read-sampling margin (`tSCO ≤ 20 ns`) calculators, 128-cell 7-bit address map (highlighting `TE0` Hamming-1 neighbors), and PID / BCR / LVR / `GETCAP1–4` decoders.
- **Protocol in Depth (Basic v1.2):** Bit-by-bit `ENTDAA` simulator & Group Addressing (`SETGRPA`, `RSTGRPA`, `DEFGRPA`), filterable v1.2 CCC catalog with Defining-Byte waveforms, IBI arbitration + MDB Group decoder, 7-step Secondary Controller handoff, Async Mode 0 timestamp correlator, dual-edge **HDR-DDR (F001)** + CRC-5 & **HDR-BT (F003)** CRC-16/32 builders, and **TE0–TE6 / CE0–CE3 / DBR** + 14-transition Target Reset Pattern explorer.
- **Non-HCI RTL Design & Verification:** Clock-cycle timing register calculator, SystemVerilog walkthroughs (break-before-make, `early=1` overlap handoffs, coincident-safe S/P/Exit/Reset detectors, wired-AND arbiter), Labs 01–07 overview, and SVA assertions.
- **MIPI I3C HCI v1.2:** System bus profiles (PCIe / USB / AMBA) & payload-only endianness, 4-section Register & Extended Capability (`0x01–0x12, 0xC0`) explorer, 64-bit Command Descriptor builder/decoder (`SRE`, `DTT 0–7`, `MIPI_CMD 0x0–0xD`), DAT/DCT/Response & all 5 v1.2 IBI Status types, PIO Queue & Error-Halt simulator, **3-pointer DMA Ring Bundle & monotonic `CHUNK_COUNTER` simulator**, and v1.2 offloads (IBI Credit Counting calculator, Auto-Command, Scheduled Commands `HT1–HT3`, Standby Controller & Dead Bus Recovery).
- **Complete v1.2 Spec Companion (635 / 635 sections):** Chapters **B0–B22** (I3C Basic v1.2: 328/328) and **H1–H12** (I3C HCI v1.2: 307/307) with instant global search (`/` or `⌘K`), collapsible sidebar tracks, sticky right-rail TOC, light/dark themes, and a 36-question self-test.

## Developing & Rebuilding

The modular source files live in `index.modular.html`, `css/`, `js/`, and `book/`. `index.html` (and `404.html`) is compiled into a single self-contained file with inline CSS, bundled JavaScript, and all 38 embedded Markdown chapters so it loads instantaneously and works both on GitHub Pages and offline from disk.

After editing any source file, rebuild and validate with:

```bash
python3 tools/build_standalone.py
cp index.html 404.html
```

Requires only Python 3 and Node.js (used for syntax validation via `node --check`).
