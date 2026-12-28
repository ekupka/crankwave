# Crankwave listening guide

Open [Crankwave Studio](http://127.0.0.1:8766/demo/) to try the engines. Run
`npm test` for a stereo comparison in `wav/catalog.wav`. Every four seconds the
next profile in [manifest order](../src/engines/index.json) starts at idle,
sweeps up under load and coasts back down. The timestamps below follow that order.

These are synthesized interpretations. The sources in the last column identify
the published specifications used for each model. Pipe lengths and losses,
combustion variation, exhaust turbulence, block resonances, microphone levels,
throttle response and vehicle loads are tuning choices. Treat other values such as idle, redline and
valve timing as estimates unless listed below. The [idle comparisons](#idle-pulse-comparisons)
describe the field recordings used to tune the diesels and Beetles. The horsepower
labels identify the real variants, not measured output from the simulation.

## Classics

| Start | Profile | What to compare | Published reference |
|---|---|---|---|
| 0:00 | Chevrolet 350 HO | Uneven pulses within each bank of the cross-plane V8. | 350 cu in, 4.00 × 3.48 in, 9.1 compression and 5,100 rpm limit. [Chevrolet 350 HO guide](https://www.chevrolet.com/content/dam/chevrolet/na/us/english/index/performance/resources/installation-guides/crate-engines/02-pdf/350-ho-base-crate-engine-12366576.pdf#page=2) |
| 0:04 | Chevrolet ZZ6 EFI | The same basic geometry with a different cam approximation, longer headers and a crossover. | 9.72 compression, 5,800 rpm and 1-8-4-3-6-5-7-2 firing order. [Chevrolet ZZ6 guide](https://www.chevrolet.com/content/dam/chevrolet/na/us/english/index/performance/resources/installation-guides/crate-engines/02-pdf/zz6-efi-deluxe-engine-19418358.pdf#page=16) |
| 0:08 | Ford Model T | Low crank speed, irregular combustion and a narrow single exhaust. | 1914 L-head inline-four, 177 cu in and two forward speeds. [The Henry Ford collection](https://www.thehenryford.org/collections/explore/artifact/230567) |
| 0:12 | VW Beetle 1200 | Listen for valve noise above the pulses from unequal pipes. | Air-cooled boxer, 1,192 cc. [Volkswagen layout](https://www.volkswagen-newsroom.com/en/vehicle-data-beetle-kaefer-12001200l-profile-19585) and [1200 ratings](https://www.volkswagen-newsroom.com/en/engine-versions-beetle-kaefer-12001200l-profile-19586) |
| 0:16 | VW Beetle 1600 | More displacement and a wider exhaust on the 1200 layout. | 1,584 cc, peak power at 4,000 rpm. [Volkswagen 1600 ratings](https://www.volkswagen-newsroom.com/en/engine-versions-beetle-kaefer-16001600i-profile-19605) |

## Motorcycles

| Start | Profile | What to compare | Published reference |
|---|---|---|---|
| 0:20 | Honda Super Cub C125 | A single exhaust pulse every two revolutions through a long silencer. | 50 × 63.1 mm, 10.0 compression and four speeds. [Honda Super Cub manual](https://cdn.powersports.honda.com/documentum/MWOM/ml.remawmom.2022_c125__super_cub__owner_s_manual.pdf#page=139) |
| 0:24 | Honda Grom | A shorter pipe and quicker throttle on the same modeled single. | Matching 124 cc geometry, five speeds. [Honda Grom specifications](https://powersports.honda.com/motorcycle/minimoto/grom/2025/grom) |
| 0:28 | Yamaha MT-07 | The firing gaps alternate between 270° and 450°. | 689 cc, 80 × 68.6 mm, 11.5 compression. [Yamaha fact sheet](https://cdn2.yamaha-motor.eu/prod/product-assets/2021/MT07/Factsheets/2021-MT07_en.pdf#page=4) and [crank design](https://global.yamaha-motor.com/showroom/event/tokyo-motorshow-2015/exhibitionmodels/mt-07/) |
| 0:32 | Honda CB750 Four | Four separate paths preserve individual pulses up to the tips. | 1969 air-cooled 736 cc inline-four with four mufflers. [Honda history](https://global.honda/en/about/history-digest/75years-history/chapter3/section1_2/) |

## Everyday sedans

The model uses fixed valve events for variable-valve engines and discrete ratios
to approximate CVTs. Compare these at the same RPM to separate muffler and intake
effects from shift timing.

| Start | Profile | What to compare | Published reference |
|---|---|---|---|
| 0:36 | Toyota Corolla LE | Long exhaust with a resonator and a large rear silencer. | 2014 1.8 L, 80.5 × 88.3 mm, 10.0 compression. [Toyota Corolla technical release](https://pressroom.toyota.com/toyota-2014-corolla-efficiency-driving-dynamics/) |
| 0:40 | Corolla LE Eco | The LE exhaust with a different intake and compression. | 10.6 compression and Valvematic. [Toyota LE Eco](https://pressroom.toyota.com/toyota-reveals-next-generation-corolla-june6/) |
| 0:44 | Honda Civic LX | Naturally aspirated four with a six-speed manual. | 1,996 cc, 10.8 compression and 6,700 rpm. [Honda Civic specifications](https://hondanews.com/en-US/releases/release-a0b13952fb564f87a2ff62a578cab50a-2016-honda-civic-sedan-specifications-features) |
| 0:48 | Honda Civic EX-T | Short manifold, turbo spool and turbine damping. Only shared sedan settings come from the LX. | Distinct 1,496 cc turbo engine, 10.6 compression and 6,500 rpm. [Honda powertrain comparison](https://hondanews.com/en-US/releases/2016-honda-civic-sedan-press-kit-powertrain) |
| 0:52 | Toyota Camry V6 | Three firing events per revolution with alternating banks. | 2018 3.5 L V6, 11.8 compression and eight speeds. [Toyota Camry technical release](https://pressroom.toyota.com/all-new-2018-toyota-camry-launch/) |

## Bus and truck diesels

| Start | Profile | What to compare | Published reference |
|---|---|---|---|
| 0:56 | Cummins B6.7 delivery truck | Long underbody exhaust and a higher governor. | Euro VI inline-six, 107 × 124 mm and 2,300 rpm. [Cummins truck and bus ratings](https://mart.cummins.com/imagelibrary/data/assetfiles/0070569.pdf#page=5) |
| 1:00 | Cummins B6.7 city bus | The same six with a shorter rear installation and lower limit. | Euro VI bus rating of 2,100 rpm. [Cummins bus ratings](https://mart.cummins.com/imagelibrary/data/assetfiles/0070569.pdf#page=5) |
| 1:04 | Cummins L9 transit bus | More displacement, lower block resonances and a rear riser. | 8.9 L and 2,200 rpm. [Cummins L9](https://www.cummins.com/en-ame/engines/products/l9-euro-vi-europe) and [transit bus ratings](https://mart.cummins.com/imagelibrary/data/assetfiles/0057805.pdf#page=6) |
| 1:08 | Cummins X15 highway tractor | The slowest diesel in the collection with a long vertical stack. | 1,700 rpm Efficiency Series governor. [Cummins highway ratings](https://mart.cummins.com/imagelibrary/data/assetfiles/0069277.pdf#page=3) The 14.9 L geometry uses the [X15 family dimensions](https://mart.cummins.com/imagelibrary/data/assetfiles/0042858.pdf#page=1) from the marine sheet. |

## Idle pulse comparisons

The original diesel idle concentrated most of its power at 30–36 Hz. The exhaust
and intake already carried that frequency. The mechanical path high-passed the
cylinder pressure changes at 700 Hz and excited three higher block modes.
It contributed very little to the next few firing harmonics.

With `bodyHz` enabled, the mechanical path soft-limits each knock impulse before
the block filters. The positive part also excites a damped resonance (Q 2.5)
along with the combustion impact described below. Set `bodyHz` to 0 to disable
that low resonance. The B6.7 city bus inherits the truck setting.

These are comparisons to similar vehicles. The Ford engine is unspecified, so
the RPM estimate assumes a four-stroke six. The ISL stands in for the L9. The
Beetle was run below its preset idle for this comparison. The B6.7 variants and
1600 use the same approach without a separate recording for each.

| Field recording and interval | Simulated idle | Harmonics compared | Recording | Original | Updated |
|---|---|---|---:|---:|---:|
| [Cummins ISL bus, chungus43A](https://freesound.org/people/chungus43A/sounds/833738/) (CC BY 4.0), 0–4 s | L9 at 700 rpm | 70 vs 35 Hz | −2.6 dB | −19.4 dB | +0.6 dB |
| [Ford LTL 9000, YellowJacketStudios](https://freesound.org/people/YellowJacketStudios/sounds/435656/) (CC0), 18–22 s | X15 at 600 rpm | 60 vs 30 Hz | +5.5 dB | −18.8 dB | +4.1 dB |
| [1961 Beetle, klankbeeld](https://freesound.org/people/klankbeeld/sounds/544344/) (CC BY 4.0), 0–4 s | 1200 at 710 rpm | 71 vs 47.3 Hz | +7.1 dB | −5.2 dB | +7.6 dB |

Estimate rpm from the spacing of the firing harmonics in the Freesound HQ
previews, using firing Hz × 120 / cylinder count. For the simulated signals,
hold the indicated speed at zero pedal on the outside mic and measure seconds
2–4. Average channels, then estimate power in ±2 Hz bands with two-second Hann
windows, 50% overlap and 0.25 Hz bin spacing. Each value is 10 log10 of the
first band's power divided by the second's. Positive means the higher harmonic
is stronger. The automated test checks the same balance at the exact harmonic
frequencies of a steady render.

### Midrange and pulse decay

The first bass update left short block clicks separated by very quiet gaps.
The mechanical mic also picks up the impact as each burn releases
5–15% of its energy. The pressure estimate drives a short knock and a
longer, irregular vibration. Their frequencies follow the profile's first
block mode. A missed burn produces neither. Exhaust afterfire is separate.

The table compares the same clips against the previous **bass update**.
Mid/bass is the power ratio of 160–1,000 Hz to 25–160 Hz using one-second Hann
windows with 50% overlap. Contrast is the difference between the 95th and
10th percentiles of 3 ms sliding RMS levels after a forward and backward
third-order Butterworth bandpass at 160–1,500 Hz. All values are dB.

| Engine | Mid/bass recorded | Bass update | First impact model | Contrast recorded | Bass update | First impact model |
|---|---:|---:|---:|---:|---:|---:|
| L9 | 0.0 | −8.7 | +1.5 | 11.5 | 20.9 | 11.8 |
| X15 | +5.2 | −6.5 | +2.2 | 7.3 | 24.3 | 12.9 |
| Beetle 1200 | +0.3 | −19.1 | −0.9 | 8.4 | 23.2 | 13.9 |

The truck and Beetle still have quieter gaps relative to the attacks than the
recordings. Microphones, surroundings and loads differ. The recordings are
measurement references only. No recorded audio is used in synthesis.

### Cylinder variation

Each cylinder has a small fixed fuel trim and ignition offset. A fraction
of its charge variation carries over to the next cycle. A weaker charge
tends to ignite later and burn more slowly. All injections in that cycle
follow the same timing shift, so the pilot spacing stays intact.

Each bore has its own mechanical noise and vibration decay. Its position
along the bank affects how strongly vibration reaches the block. The
noise and fuel sequences are independent and repeatable, so changing an
acoustic setting leaves the sequence of charges intact.

### Gasoline idle and throttle noise

The block strike on a four-stroke gasoline engine now responds to the
pressure rise during 5–15% heat release. It uses the same response law as
the rattle, with the first block frequency in place of the third. An
explicit `rattleHz` scales both response frequencies proportionally. The
body and panel still receive the full leading impulse. Pressure rise is a
useful estimate of excitation. The 25 kPa scale is a tuning assumption.

Weakening that strike alone left long quiet gaps on the singles. The five
current bikes, Punto and Corolla profiles now include a crankcase mode
(`caseHz`). It responds to cylinder pressure and the reciprocating inertia
of the piston and rod, with primary and second-order acceleration. Each
valve closing also excites a short vibration through the head cover. The
three Honda singles use pressure in the existing silencer lining to drive
a steel wall. Its acceleration radiates alongside the tip. Changing
`shellMm` changes the moving mass at a fixed `shellHz`. These acoustic
paths leave crank torque, valve flow and exhaust reflections alone.

The bearing and casing paths are motivated by [Mohite et al. on motorcycle
engine vibration](https://doi.org/10.4271/2015-01-2244) and [Maruyama and Naoe
on a small air-cooled single](https://doi.org/10.4271/2014-32-0105).
Frequencies, damping, reciprocating mass per piston area (45 kg/m²),
wall thickness and effective radiating area are estimates.

| Outside mic, idle | Previous contrast | Updated contrast |
|---|---:|---:|
| CG 160 | 26.5 dB | 12.5 dB |
| Grom | 27.0 dB | 13.4 dB |
| Super Cub | 24.9 dB | 12.3 dB |
| MT-07 | 14.8 dB | 8.7 dB |
| CB750 | 21.7 dB | 11.0 dB |

Contrast uses the sliding 3 ms method in [Midrange and pulse decay](#midrange-and-pulse-decay)
on seconds 2–5 at zero pedal and preset idle. For context, the median of
eight two-second windows at 18–34 s in [16HPanskaFantys_Tomas's Yamaha
YBR 125 idle](https://freesound.org/people/16HPanskaFantys_Tomas/sounds/499236/)
(CC0, HQ preview) was about 11 dB. Its firing harmonics suggest roughly
1,200 rpm. At 1,200 rpm the updated Honda singles still measure 18–19 dB.
Motorcycle, microphone and surroundings differ. The automated test uses
the existing 160–1,200 Hz approximation with non-overlapping windows.

The throttle jet used to reach the microphone directly. The gasoline
model now estimates how much sound travels upstream through the throttle
opening, using the area change into the duct. This signal travels once
through the same delay, wall loss and inlet radiation response as the
intake waves. It stays separate from the manifold pressure solver.
Calibration retains the original full-jet reference.

On the legacy Grand Prix V10 at 8,000 rpm and 20% pedal, 8–16 kHz power
relative to 200–1,600 Hz fell from −13.6 to −23.3 dB. At full pedal it
changed from −26.5 to −26.9 dB. These are four-second outside-mic
holds after two seconds of warmup, averaged to mono with the spectrum
estimator in the engine tests. These levels track the hiss regression.
We have no matched recording of this race engine.

### Idle burn on the bikes

The bikes and the kart still sounded poppy at idle. Two midrange events per
cycle came from two causes. The block strike at ignition led the exhaust
pulse by 15–20 ms. The exhaust itself opened below atmospheric pressure, so
each pulse began with a gulp and returned as one tall spike.

[Saito and Adachi](https://global.honda/en/technical-review/PDF/013-1/013-1_41e.pdf)
measured a 996 cc V-twin motorcycle engine on idle throttle at 1,500 rpm. In
a normal cycle the pressure falls all the way from top dead center, and the
exhaust valve opens at about 1.7 bar absolute (read off their Fig. 10).
Only a misfiring cycle opens below atmospheric. The table shows our engines
idling freely, with the cylinder pressure at 126–130° after top dead center.

| Engine | Previous pressure | Updated pressure | Previous skew | Updated skew |
|---|---:|---:|---:|---:|
| CG 160 | 0.68 atm | 1.74 atm | +1.03 | −0.29 |
| Super Cub | 0.66 atm | 1.49 atm | +1.24 | +0.04 |
| Grom | 0.65 atm | 1.50 atm | +1.66 | −0.66 |
| GX390 | 0.76 atm | 1.80 atm | +1.57 | −0.62 |
| MT-07 | 0.75 atm | 1.53 atm | +0.53 | −0.42 |
| CB750 | 0.78 atm | 1.75 atm | +1.10 | −0.13 |

Skew describes the tailpipe signal below 2 kHz. A tall one-sided spike is far
from zero. Three idling singles gave −0.90 to +0.59: a [Ténéré
250](https://freesound.org/s/510230/), a [Honda ATV](https://freesound.org/s/450135/)
(both CC0) and an [MT-03](https://freesound.org/s/368210/) (CC BY 3.0).

`burnDilution` stretches the burn as leftover exhaust gas slows the flame.
The flame speed follows Rhodes and Keck. The exponents are fitted: 2.5 for the
singles and 1.1 for the MT-07 and CB750, whose valve overlap already traps
more gas. `accessory` adds the alternator, which loads a 125 at idle more
than its modelled friction does. The wattages are estimates.

Engines with `burnDilution` also use a steeper roll-off for the block strike
on slow burns. Their exhaust valve noise grows with the square of the flow
speed instead of the cube, and its pitch follows the speed. This keeps some
rustle on the slow part of the pulse. Just above idle at 8% pedal it adds
treble: 4–12 kHz power relative to 200–1,600 Hz rose by 2–10 dB, most on the
CB750, where that band used to drop out between idle and acceleration. All
other profiles keep the earlier laws, including those matched to recordings.

The Cub and Grom also lose 4–5 dB of 20–160 Hz bass at idle, because the
gulp and its return were most of it. Valve and block noise therefore stand
out more. The table compares them with a [recorded 125 cc
bike](https://freesound.org/s/499236/), over two seconds at preset idle on the
Outside mic. Bands are relative to 20–160 Hz. The recording's mic position is
unknown, so treat it as a rough guide. The Grom's midrange now overshoots it.

| | 160 Hz–1 kHz | 1–4 kHz | Contrast |
|---|---:|---:|---:|
| Recorded 125 | −2.7 dB | −6.2 dB | 11.4 dB |
| Super Cub, previous / updated | −8.7 / −4.1 dB | −12.3 / −7.1 dB | 12.7 / 13.8 dB |
| Grom, previous / updated | −4.1 / +1.6 dB | −11.1 / −5.3 dB | 15.8 / 16.4 dB |

By the contrast measure above, the GX390 fell from 23.2 to 16.3 dB at idle.
At 1,200 rpm the Honda singles fell from 18–19 to 16–17 dB. At their preset
idle they rose by 1–2 dB, since the exhaust now carries more of the midrange.

### Gasoline rattle

For the rattle after the initial strike, the model measures how quickly heat release
raises cylinder pressure during the leading edge of the burn. A gradual
rise excites less rattle. The response time comes from the third block
mode unless the profile sets `rattleHz`. The Beetles and Kombi explicitly
use a longer response time to retain their mechanical noise. Changing
`bodyHz` still affects the low thump, knock response and calibration,
but leaves the rattle response time alone.

In the first pressure-driven version, with zero pedal at preset idle on
the Outside mic, the 1–4 kHz band relative to 20–160 Hz fell by about
12.6 dB on the Punto, 12.5 dB on
the Corolla LE and 8.4 dB on the Grom. It changed by less than 1 dB
on both Beetles and the Kombi. These are simulator comparisons using
the two-second renders and spectrum estimator in the engine tests.

### Diesel injection strategies

The model schedules each cylinder's releases in crank degrees once per
firing. Each pilot, main and late burn has its own leading pressure rise.
The sum of all releases drives the same cylinder pressure, torque and
exhaust flow. Increasing a pilot or late share takes energy out of the
main burn. Pilot heat also reduces the fraction of the main charge that
burns rapidly. The rest burns more gradually. Changing when fuel burns
can shift the simulated torque even when total fuel is unchanged.

These settings are estimates. The recordings do not establish
the factory injection maps. Shares are percentages of total fuel and
angles mark the start of each burn relative to the main burn.

| Profile | Pilot | Late |
|---|---|---|
| Cummins L9 and X15 | None | None |
| Cummins B6.7 truck and bus | 8% at −9° | None |
| Scania V8 open pipe and R730 | 4.5% at −10° | None |
| Ducato 2.3 | 6.5% at −8° | 3.5% at +31° |
| Amarok V6 TDI | 4.4% at −12° and 6.6% at −6° | 4.5% at +26° |

### Diesel clatter and cabin isolation

The reference van is a **2004 Fiat Ducato 2.3 JTD**. Its idle is close to
the MultiJet preset's 800 rpm. The models are related, and their injection
systems can differ. At 0:16–0:30 the open bay has strong firing harmonics
around 81, 108, 134 and 161 Hz. Inside at 0:07–0:09 the 53 Hz line dominates.
The updated preset combines a 54 Hz body mode with a 128 Hz panel and a
1,910 Hz head resonance.

Across the diesels, premixed pressure and the rate of heat release drive
a short burst through the upper two block modes. Its strength varies by
bore diameter and cylinder position. Overlapping bursts add energy as the firing interval
shortens. The head decays in about 9.5 ms and the diffuse vibration in
about 67 ms (time constants). Neither depends on the idle setting.
Fuel cut lets both die away. The bay mic picks up less mount motion,
while the cabin filters the airborne sound and transmits body vibration.

The **Scania R730** comparison uses 0:00.5–0:06.5 from one cabin loop.
The roughly 9.34 Hz rotation estimate suggests 560 rpm. The 28 and 56 Hz
peaks are unusually strong relative to the expected 37.3 Hz V8 firing line.
The clip alone cannot establish the engine configuration. The preset keeps
eight firings per two turns. Both Scania profiles share an estimated
bore layout. Cylinder pressure acts on the cab through pitch and bending
modes. Changing the exhaust leaves the bore layout intact. Sustained
cab motion reduces the coupling to keep those resonances
from masking the engine under load. The 28 and 56 Hz resonances are
tuning estimates. At 600 rpm the corresponding pressure components
move to 30 and 60 Hz. The simulated cabin still has a stronger
37.3 Hz component at idle than the recording.

Each entry below is 1–4 kHz power relative to 20–160 Hz, in dB. Average
channels at 48 kHz and use one-second Hann windows with 50% overlap.
Hold zero pedal at the indicated speed, let the simulation settle for
two seconds and measure the same duration as the reference. The earlier
build used the matching internal C++ mic for each comparison.

| Mic | RPM | Recording | Original | With RPM fade | Pressure-driven | Staged injection and cylinder variation |
|---|---:|---:|---:|---:|---:|---:|
| Ducato engine bay | 806 | +2.2 | −6.4 | +2.5 | +2.6 | +2.3 |
| Ducato cabin | 800 | −20.1 | −15.2 | −20.4 | −20.4 | −20.4 |
| R730 cabin | 560 | −23.7 | −16.3 | −24.1 | −23.8 | −24.3 |

Using the 3 ms midrange contrast measure above, the Ducato bay went from
15.2 to 10.4 dB with pressure-driven impacts and to 10.0 dB with staged
injection and cylinder variation, against 8.2 dB in the recording. The tests check
band balance, pulse modulation, fuel cut and the movement of the cab peaks.
At 1,344 rpm the R730 test checks that the head remains audible under
load and that changing the idle target alone leaves the audio unchanged.
These recordings cover idle. Loaded operation remains an extrapolation.

### Warm idle

With the game holding RPM, the governor has no speed error to correct. The
initial bypass opening now estimates the required airflow from displacement,
idle speed, throttle area, friction and compression. Diesels start at 15%
fuel, near the 14–16% seen with the four Cummins profiles in neutral. When the
simulation owns RPM, the governor keeps adjusting the initial setting.

The following figures are target / measured mean RPM at zero pedal, in neutral
or with the propeller attached, from seconds 11–14 after a warm start.
Measurements use the updated cylinder model and sample RPM every 128 frames. Where
no service data is listed, the target is a tuning estimate.

| Profiles in catalog order | RPM | Basis |
|---|---|---|
| 350 HO, ZZ6, Model T | 720 / 718, 810 / 810, 480 / 481 | Retained the two small-block tunes and slow Model T idle. |
| Beetle 1200, 1600 | 750 / 747, 850 / 846 | Lowered the 1200 from 820 toward the recorded cadence. Both are in the [manual-transmission range](https://www.vwmanual.ru/en/rest/beetle/power/fuel/proverka-i-regulirovka-oborotov-holostogo-hoda). |
| Super Cub, Grom | 1400 / 1400, 1400 / 1400 | Honda specifies 1400 ± 100 for the [Cub](https://cdn.powersports.honda.com/documentum/MWOM/ml.remawmom.2022_c125__super_cub__owner_s_manual.pdf#page=140) and [Grom](https://cdn.powersports.honda.com/documentum/MWOM/ml.remawmom.2022_grom125_owner_s_manual.pdf#page=117). |
| MT-07, CB750 | 1300 / 1300, 1000 / 997 | [MT-07 manual](https://motobrum.com/wp-content/uploads/MT07-21-24.pdf#page=86) and [later CB750 K7 family comparison](https://www.jk-data.fi/honda/pdf/workshop/k7_ws_3.pdf#page=10). |
| Corolla LE, LE Eco | 720 / 720, 700 / 700 | Eco now has a separate target at the top of the [2ZR-FAE warm check range](https://www.jdmfsm.info/Auto/Japan/Toyota/Corolla/E170%20Corolla%20Auris%20%282012-2019%29/2014-2015%20Corolla%20ZRE172%20Service%20Manual%20USA%20%28N00041%29/N00041/manual/repair/contents/RM1000000009IO0.html). |
| Civic LX, EX-T, Camry V6 | 750 / 750, 720 / 720, 680 / 679 | Matched the [Civic no-load targets](https://www.civicx.com/forum/servicemanual/SM_28.pdf#page=26) and retained the Camry within its [650–750 range](https://estimate.mymitchell.com/t3Portal/document/rm/RM3390U/xhtml/RM1000000014WAW.html). |
| B6.7 truck, B6.7 bus, L9, X15 | 700 / 700, 720 / 720, 700 / 700, 600 / 601 | Retained the recorded cadences and checked related Cummins ratings for the [B6.7](https://mart.cummins.com/imagelibrary/data/assetfiles/0032991.pdf#page=2), [L9](https://mart.cummins.com/imagelibrary/data/assetfiles/0032350.pdf#page=2) and [X15](https://mart.cummins.com/imagelibrary/data/assetfiles/0070491.pdf#page=2). Installations differ. |
| O-320-A, O-320-D | 650 / 651, 650 / 650 | Retained both targets with propeller load. |
| Kombi 1500, CG 160, GX390 Kart | 800 / 801, 1400 / 1400, 1400 / 1399 | VW Type 2 air-cooled idle, Honda CG 160 factory spec (1,400 ± 100 rpm) and Honda GX390 idle spec (1,400 ± 150 rpm). |
| 458 Italia, Huracán LP 610-4 | 950 / 950, 900 / 901 | High-revving exotic idle targets for flat-plane V8 and odd-fire V10. |
| Amarok V6 TDI, Ducato 2.3, OF-1721 | 750 / 751, 800 / 800, 650 / 650 | Common-rail V6 pickup, light commercial van and heavy 4-cylinder urban bus idle targets. |
| Punto 1.2, Gol AP 1.8, Mazda3 2.0, Renegade 1.4T, Duster 2.0 | 800 / 800, 850 / 846, 700 / 700, 750 / 748, 750 / 750 | Warm neutral idle targets matching published service ranges for each inline-four. |
| Mazda RX-7 FD | 800 / 807 | Twin-rotor warm idle target. |
| Scania V8 open pipe, R730 | 550 / 550, 560 / 561 | The R730 target follows the rotation rate estimated from the cabin loop. |

The 20 legacy profiles also ran through the neutral check. Only the twin-rotor
target changed, from 1150 to 1300 rpm. In a 40-second run the old target let
the engine dip below the automatic restart threshold. The new setting retained
uneven firing and averaged 1315 rpm over seconds 11–14 in the latest run.

## Light aircraft

Use **Engine run-up** on the bench to hear the propeller load control RPM.
All three profiles use the same commanded RPM sweep. The two-blade propeller is assumed for the O-320s and specified for the Skyhawk.

| Start | Profile | What to compare | Published reference |
|---|---|---|---|
| 1:12 | Lycoming O-320-A | Opposed four with a common collector and direct propeller drive. | 319.8 cu in, 150 hp at 2,700 rpm, 7.0 compression and 1-3-2-4 firing order. [Lycoming operator’s manual](https://www.lycoming.com/sites/default/files/attachments/O-320%2520Operator%2520Manual%252060297-30.pdf#page=16) |
| 1:16 | Lycoming O-320-D | Higher compression and separate outlets for the two sides. | 160 hp at 2,700 rpm and 8.5 compression. [Lycoming specifications](https://www.lycoming.com/sites/default/files/attachments/O-320%2520Operator%2520Manual%252060297-30.pdf#page=16) and [cylinder positions](https://www.lycoming.com/sites/default/files/attachments/O-320-D2J%2520Parts%2520Catalog%2520PC-O-320-D2J.pdf#page=9) |
| 2:24 | Lycoming IO-360-L2A | Longer stroke with the same 90 Hz blade passage at 2,700 rpm. Collector geometry, inertia and combustion variation are estimates. | [Cessna Skyhawk](https://cessna.txtav.com/en/piston/cessna-skyhawk), 180 hp, fixed-pitch two-blade propeller. [Lycoming manual](https://www.lycoming.com/sites/default/files/attachments/O-HO-IO-HIO-AIO%2520%2526%2520TIO-360%2520Oper%2520Manual%252060297-12.pdf), 5.125 × 4.375 in, 8.5:1 compression. |

## Serra3D vehicle catalog

Appended after the original 20 engines to cover the [Serra3D vehicle inventory](SERRA3D-VEHICLES.md) without shifting existing numeric IDs.

| Start | Profile | What to compare | Published reference |
|---|---|---|---|
| 1:20 | VW Kombi 1500 | Deeper crosswise bus silencer and heavier flywheel on the Beetle flat-four layout. | 1969 VW Type 2, 1,493 cc (83 × 69 mm), 7.5:1 compression, 44–53 hp at 4,000–4,200 rpm, 4-speed manual. |
| 1:24 | Honda CG 160 | Undersquare commuter single with crisper mid-range bark and five speeds. | 162.7 cc (57.3 × 63.0 mm), 9.5:1 compression, 14.9–15.1 hp at 8,000 rpm, 1,400 rpm idle, 5-speed manual. |
| 1:28 | Honda GX390 Rental Kart | Large-bore pushrod utility single through a short kart header and single direct ratio. | 389 cc (88 × 64 mm), 8.2:1 compression, OHV air-cooled single, 1,400 rpm idle, ungoverned rental-kart rev ceiling (~5,200 rpm). |
| 1:32 | Ferrari 458 Italia | Even 90° flat-plane V8 firing every quarter-turn with dual equal-length banks and a 9,000 rpm shriek. | 4,497 cc Tipo F136 F (94 × 81 mm), 12.5:1 compression, 1-5-3-7-4-8-2-6 firing order, 570 PS at 9,000 rpm, 7-speed DCT. |
| 1:36 | Lamborghini Huracán LP 610-4 | 54°/90° uneven V10 firing pairs create strong 0.5× and 1.5× half-order wail across dual banks. | 5,204 cc 90° V10 (84.5 × 92.8 mm), 12.7:1 compression, 1-6-5-10-2-7-3-8-4-9 odd-fire crank, 610 PS at 8,250 rpm, 7-speed DCT. |
| 1:40 | VW Amarok 3.0 V6 TDI | 90° V6 turbodiesel with subtle 108°/132° split-pin cadence, common-rail knock and 8-speed gearing. | 2,967 cc EA897 V6 TDI (83 × 91.4 mm), 16.0:1 compression, 1-4-3-6-2-5 firing order, 225–258 PS, 8-speed automatic. |
| 1:44 | Fiat Ducato 2.3 MultiJet | Four-cylinder European commercial turbodiesel with underbody box muffler and brisk light-van spool. | 2,287 cc Iveco F1A inline-4 (88 × 94 mm), 16.2:1 compression, 130 hp at 3,600 rpm, 6-speed manual. |
| 1:48 | Mercedes-Benz OF-1721 | Deep 4.8 L four-cylinder bus diesel — slower, heavier chug than the six-cylinder Cummins buses. | 4,801 cc OM 924 LA inline-4 (106 × 136 mm), 17.5:1 compression, 208 cv at 2,200 rpm, 6-speed manual. |
| 1:52 | Fiat Punto 1.2 8V | Small-displacement Italian commuter four with short ratio spacing and warm 8-valve intake thrum. | 1,242 cc FIRE 8V (70.8 × 78.9 mm), 9.8:1 compression, 60 PS at 5,000 rpm, 5-speed manual. |
| 1:56 | VW Gol G1 1.8 AP | Long-stroke 1980s Brazilian AP-1800 with freer sport muffler and crisp carburetted/mechanical bite. | 1,781 cc EA827/AP-1800 (81 × 86.4 mm), 12.0:1 ethanol compression, ~99 cv at 5,600 rpm, 5-speed manual. |
| 2:00 | Mazda3 2.0 Skyactiv-G | High-compression 13:1 inline-four with long 4-2-1 header pipes and dual rear outlets. | 1,998 cc PE-VPS Skyactiv-G (83.5 × 91.2 mm), 13.0:1 compression, 155 hp at 6,000 rpm, 6-speed. |
| 2:04 | Jeep Renegade 1.4 MultiAir | Compact 1.4 L turbogasoline four with quick boost, muted turbine exhaust and crisp blow-off valve. | 1,368 cc FIRE MultiAir Turbo (72 × 84 mm), 9.8:1 compression, 160 hp at 5,500 rpm, 6-speed. |
| 2:08 | Renault Duster 2.0 16V | Undersquare 2.0 L utility SUV inline-four with short patrol-friendly 6-speed gearing and deeper intake boom. | 1,998 cc F4R 16V (82.7 × 93.0 mm), 11.05:1 compression, 148 cv (ethanol) at 5,750 rpm, 6-speed manual. |

## Additional profiles

| Start | Profile | What to compare | Reference |
|---|---|---|---|
| 2:12 | Mazda RX-7 FD (13B-REW) | Two exhaust pulses per shaft revolution. Each rotor’s three faces share a short header. One turbo model approximates the sequential pair. | 1993 RX-7, 2 × 654 cc, 9.0:1 compression, 5-speed manual. |
| 2:16 | Scania V8 Truckmax Open Pipe | Listen for the uneven beat down each stack under load and the turbo winding down on lift-off. | Scania DC16, 16.4 L V8 (130 × 154 mm). The Truckmax-inspired setup uses two straight 102 mm pipes with partial mixing at the turbo and no mufflers. |
| 2:20 | Scania R730 V8 Diesel | Try the 560 rpm idle in Cabin, then compare the muffled bank pulses in Outside. | The [2010 R730 launch specifications](https://en.wikipedia.org/wiki/Scania_PRT-range#First_generation) give 537 kW and 3,500 Nm. The model inherits the DC16 geometry above. Idle is estimated from the [cabin recording](#diesel-clatter-and-cabin-isolation). Limiter (2,100 rpm), boost, combustion and drivetrain settings are modeling assumptions. The expansion chamber, bank mixing and whistle level approximate a road exhaust. |

### Kombi body and exhaust

The Kombi keeps the combustion impact. Its 78 Hz body mode responds to
combustion and the bending moment from unequal headers. A 53 Hz panel
rings on each successful burn. The 119 Hz muffler casing responds to the
pressure in the silencer's lining. The 65 Hz high-pass acts on tailpipe radiation alone.
These are estimated acoustic parameters. The engine still idles at 800 rpm.

The listening reference was a Garagem do Bellote TV cabin recording.
For comparison, replay the estimated engine speed with the C++ cabin mic
and a half-open pedal during acceleration. The actual pedal position and
recording chain are unknown. In the 21–24.5 s window the dominant bass peak
was 61 Hz in the recording, 30 Hz in 0.2.0 and 61 Hz in 0.3.0. The recording
cannot establish the isolated tailpipe response. The game uses the outside
mic. Its regression test compares firing harmonics against the half-frequency
component at idle and three loaded speeds.

### Shared model in 0.4.0

The earlier tables document previous iterations. The new model applies to
all profiles. A damped mount responds to cyclic torque. When a game supplies
RPM, the crank also advances and retards within a cycle according to the
specified inertia. The 12 Hz mount frequency, effective header lever arms
and silencer volume split are estimates. The calibrated V8 level at 4,620 rpm
and full pedal was 0.14182 RMS, measured over seconds 2–3.

For the same cabin recording, the 8–12 s idle peak moved from 74 to 49 Hz
at the estimated speed of about 740 rpm. The recording peaks at 49 Hz.
The outside mic at the game's 800 rpm peaks at 53 Hz.

For acceleration, split seconds 15–18.5, 21–24.5, 61–64 and 68–73 into
30 non-overlapping half-second windows. Average channels, apply a Hann
window and zero-pad to a 1 Hz grid. In 20 of 30 windows in 0.3.0 and 28
of 30 in 0.4.0 the strongest 20–159 Hz component of the simulated cabin
was within 2 Hz of the recording. This measures which harmonic dominates
given the estimated RPM trace from the same recording. It does not validate
the driving model or the whole timbre. Over seconds 21–24.5 the 1–4 kHz
band relative to 20–160 Hz was about 9 dB weaker than in the recording,
which includes other sounds in the cabin.

### Exhaust texture and silencing

Two gaps made every exhaust sound synthetic. The waveform repeated almost
exactly from one engine cycle to the next, which the ear hears as a buzzer.
Real exhaust noise above about 1 kHz is mostly turbulence that differs in
every cycle. The silencers also barely muffled anything above 150 Hz, and the
tip radiated treble equally in all directions.

The recordings are a [Scion FR-S dyno pull](https://freesound.org/s/183654/)
(CC0, tip mic, no road noise) and a
[Volvo S60 five-cylinder driving](https://freesound.org/people/el-bee/sounds/644878/)
(CC BY-NC 4.0, mic at the tip). Track the crank phase from the firing harmonics.
Then render an estimated model of the same engine layout, exhaust mic only, along
the same RPM trace. Neither model ships in the catalog.

The first table gives the share of each band that repeats every cycle. Resample
each signal to a fixed number of samples per cycle and compare the energy at whole
multiples of the cycle frequency with the energy between them.

| FR-S band | Recording 5,040 rpm | Before | After | Recording 7,015 rpm | Before | After |
|---|---:|---:|---:|---:|---:|---:|
| 400–800 Hz | 75% | 99% | 85% | 88% | 99% | 95% |
| 800–1,600 Hz | 44% | 97% | 47% | 39% | 99% | 70% |
| 1.6–3.2 kHz | 10% | 86% | 20% | 33% | 94% | 44% |
| 3.2–6.4 kHz | 0% | 66% | 6% | 12% | 79% | 16% |

The second gives the level of each band relative to the whole signal, in dB,
on the Volvo under load. Above 400 Hz the recording includes tire and wind
noise, so the exhaust alone is quieter than listed.

| Volvo band | Recording 2,800 rpm | Before | After | Recording 5,760 rpm | Before | After |
|---|---:|---:|---:|---:|---:|---:|
| 150–400 Hz | −13 | −19 | −19 | −2 | −23 | −3 |
| 400–800 Hz | −22 | −7 | −29 | −10 | −5 | −9 |
| 800–1,600 Hz | −22 | −4 | −24 | −9 | −5 | −9 |
| 1.6–3.2 kHz | −29 | −8 | −26 | −14 | −5 | −11 |
| 3.2–6.4 kHz | −38 | −15 | −34 | −25 | −11 | −17 |

The turbulence share follows the square of the Mach number in the valve gap.
That keeps idle clean. Half of each lining sits at either end of its tube.
Spreading it over four joints absorbed 20–30 dB more than the recordings.
At idle, a [1964 Chrysler V8](https://freesound.org/s/240671/) (CC BY 4.0) and the
350 HO at the same 785 rpm agree within 2 dB from 150 to 800 Hz. Above that
the model is 6–7 dB brighter.

Differences that remain:

- Near redline the exhaust still repeats more than the recording.
- At idle the first firing harmonic is too strong. In the Chrysler clip the second
  one is 17 dB stronger, with uneven cylinders adding lines around it. In the
  model the second is 14 dB weaker. The 80 Hz low cut on tip radiation recovers
  9 dB of that on the V8. The recorder may also lose some bass.
- The low cut, lining dimensions and turbulence strength are fits to a few
  recordings with unknown microphones.

The level calibration now weighs the exhaust [like the ear does](CALIBRATION.md).
The Kombi and Grom set `exLevel` to keep their previous balance of exhaust and
engine noise. The calibrated V8 level at 4,620 rpm and full pedal is now
0.14525 RMS. The tests check that treble bursts follow the pulses at low RPM and
that the 1.6–3.2 kHz band changes from cycle to cycle near redline.

## Where the checks do not reach

The comparisons above cover idle harmonic balance, midrange level, pulse
contrast, warm-idle speed and selected Kombi accelerations. The sweep and
drive in [PERFORMANCE.md](PERFORMANCE.md) compare against the desktop
simulation. Dedicated recording comparisons are still missing for
the following conditions.

- **Lift-off and deceleration.** The overrun fuel cut and any afterfire leave
  the exhaust carrying most of the sound — the regime where exhaust gas
  dynamics dominate.
- **Transients.** Throttle snaps, shifts and rev-limiter hits pass through the
  four-second slots but have no dedicated comparison.
- **Cold start and catch.** In the Ducato clip cranking starts near 0:02 and
  the firing line reaches about 36 Hz (1,080 rpm) near 0:03.5. The demo
  peaks closer to 990 rpm about 2.8 seconds after cranking starts. This
  idle tune leaves the starter, governor and warm-start behavior unchanged.
- **Sustained high load.** Two loaded RPM sweeps now cover
  [exhaust texture and balance](#exhaust-texture-and-silencing). Neither
  isolates wave steepening or pipe temperature near redline.

Before any rework of the exhaust model, record and compare these regimes
first — that is where a missing term is most likely to hide.
