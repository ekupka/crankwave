# Serra3D vehicle inventory

Vehicles in the Serra3D game (`../serra3d`, Three.js + TypeScript), mapped to the
engine character each needs and the closest preset in `src/engines/` or
`docs/engine-presets.csv`. Compiled 2026-12-26 from `src/frota-carros.ts`,
`src/base3da/cars.ts`, `src/transito-centro.ts`, `src/modelos-transito.ts` and
`src/dados/frota-carros-licenca.txt`.

## Drivable (`Car` class)

| kind | Model | Real engine | Game spec | Preset (`src/engines/`) |
|---|---|---|---|---|
| `van` | VW Kombi 1969 — player van, friends' vans, white one in the Rosa Branca mission | air-cooled flat-4 (1,493 cc) | ~86 km/h, acc 7.4 | `vw-kombi-1500` (ID 20) |
| `moto` | one bike mesh, 3 carenagem variants: naked, trail (high fender + windscreen), sport-faired | small single-cylinder, CG 160-style | ~112 km/h, acc 9.5 | `honda-cg-160` (ID 21); `yamaha-mt-07` (ID 7) for the sport-faired variant |
| `sport` | supercarro — 3 showroom colors + race car | exotic V8/V10, turbo assist in game | 250 km/h, acc 13 | `ferrari-458-italia` (ID 23, flat-plane V8) or `lamborghini-huracan` (ID 24, odd-fire V10) |
| `kart` | rental kart, 6 colors (one per multiplayer slot) | 389 cc GX-class single, direct drive | ~70 km/h, acc 7.5 | `honda-gx390-kart` (ID 22) |

`Car` drives forward/reverse with a single gear flag (`marcha`); gearing and rpm
exist only for sound. `v.cargaMotor` (0–1 load) and `v.hp` (damage) are the
inputs an engine module needs, plus `v.speed`/`v.forward`.

## NPC fleet — 11 GLB models, `src/dados/frota-carros.glb`

Picked per car id from 10 shapes (`seda`, `seda-medio`, `hatch`, `compacto`,
`fusca`, `kombi`, `suv`, `jipe`, `furgao`, `picape`). Three color palettes:
modern, classic (`fusca`/`kombi`), work (`furgao`).

| Shape | Source model | Real engine | Preset (`src/engines/`) |
|---|---|---|---|
| `seda` | Generic sedan 2010 | gasoline inline-4 | `toyota-corolla-le` (ID 9) |
| `seda-medio` | Mazda 3 sedan | 2.0 L Skyactiv-G inline-4 | `mazda-3-skyactiv-g` (ID 30) |
| `hatch` | Modern hatchback | gasoline inline-4 | `toyota-corolla-eco` (ID 10) |
| `compacto` | Fiat Punto mk2 (3-door) | 1.2 L 8V FIRE inline-4 | `fiat-punto-1200` (ID 28) |
| `fusca` | VW Beetle | air-cooled flat-4 | `vw-beetle-1200` (ID 3) / `vw-beetle-1600` (ID 4) |
| `kombi` | VW Kombi 1969 | air-cooled flat-4 | `vw-kombi-1500` (ID 20) |
| `suv` | Generic SUV | gasoline V6 | `toyota-camry-v6` (ID 13) |
| `jipe` | Jeep Renegade 2016 | 1.4 L MultiAir Turbo inline-4 | `jeep-renegade-14t` (ID 31) |
| `furgao` | white cargo van | 2.3 L MultiJet turbodiesel inline-4 | `fiat-ducato-23-multijet` (ID 26) |
| `picape` | VW Amarok | 3.0 L V6 TDI turbodiesel | `vw-amarok-v6-tdi` (ID 25) |
| Gol de som (`carroDeSom`) | Gol G1, lowered, speaker box | 1.8 L AP-1800 inline-4 (music dominates) | `vw-gol-ap-1800` (ID 29) |

### NPC specials (same `CarroNpc` sim)

| Vehicle | Real engine | Preset (`src/engines/`) |
|---|---|---|
| `motociclista` — rider on the same 3 bike variants | CG-style single-cylinder | `honda-cg-160` (ID 21) |
| `onibusCitral` — Citral urban 12 m coach, Canela + Nova Petrópolis, rideable | 4.8 L OM 924 LA bus diesel | `mercedes-of-1721` (ID 27) |
| `viatura` — Brigada Militar Duster, plates 12906/12907, bases catedral/praça | 2.0 L F4R 16V inline-4 | `renault-duster-20` (ID 32) |
| `destinoPiloto` — transfer/pilot car, fixed itineraries from Praça Matriz | fleet model | as its shape |

Parked-only vehicles use 5 generic bodies + fastback + taxi from
`modelos-vida-piloto.js` (incl. taxis on Rua Corrêa) — no engine sound needed
unless they start moving.

## Buses and aircraft

| Vehicle | Real engine | Preset (`src/engines/`) |
|---|---|---|
| Bustour — double-decker tourist bus, 2 per city on fixed circuits, rideable | big 6-cyl diesel | `cummins-l9-bus` (ID 16) |
| Cobraspesca coach — parked at its lot by the rodoviária | urban/charter diesel | `mercedes-of-1721` (ID 27) or `cummins-b67-bus` (ID 15) |
| `aviao` — Canela Cessna 172, modeled here as the 172SP | 180 hp Lycoming IO-360-L2A, two-blade fixed-pitch propeller | `lycoming-io-360-l2a` (ID 36) |

Serra3D’s `src/modelo-aviao.ts` references the local school’s 172 without specifying a variant. The [Canela fleet](https://aeroclubedecanela.com.br/aeronaves/) includes both PR-BSG (172SP) and PT-DNE (172K). For the latter, `lycoming-o-320-d` (ID 19) approximates the listed 160 hp Lycoming. The club does not specify its engine suffix.

No engine: bicycle, pedalinho (pedal boat), skate, snowboard, bondinho
(cable car), patinete elétrico (electric whine already in the game).

## Current audio state in serra3d (`src/som.ts`)

- Three procedural voices: `van` (4-cyl, 800–4300 rpm), `moto` (single,
  1350–9000), `sport` (flat-plane V8, 960–8400), each with a fake gearbox
  (`relacoes`), clutch slip, shift/reverse samples, plus recorded Ogg loops
  layered on top. The kart reuses the `moto` voice.
- NPC traffic: one generic `traffic_passby` sample for the loudest nearby
  vehicle, `pesado` flag for buses — no per-engine simulation.
- Airplane: dedicated 2-layer prop synth driven by `aviao.{potencia, ritmo}`.
- `cars.ts` SPECS also has unused `sedan`/`police`/`bus`/`tram`/`train` kinds.

## Preset roster (all vehicles covered)

1. Air-cooled flat-4 — Kombi (`vw-kombi-1500`), Fusca (`vw-beetle-1200` / `vw-beetle-1600`)
2. Bike & kart singles — moto / motociclista (`honda-cg-160`, `yamaha-mt-07` for faired), rental kart (`honda-gx390-kart`)
3. Exotic supercars — sport (`ferrari-458-italia` flat-plane V8, `lamborghini-huracan` odd-fire V10)
4. Light & heavy diesels — picape (`vw-amarok-v6-tdi`), furgao (`fiat-ducato-23-multijet`), Citral/Cobraspesca (`mercedes-of-1721`), Bustour (`cummins-l9-bus`)
5. Compacts, sedans & SUVs — compacto (`fiat-punto-1200`), Gol de som (`vw-gol-ap-1800`), Mazda 3 (`mazda-3-skyactiv-g`), generic sedan/hatch (`toyota-corolla-le` / `-eco`), Jeep Renegade (`jeep-renegade-14t`), Brigada Militar Duster (`renault-duster-20`), generic SUV (`toyota-camry-v6`)
6. Aircraft piston — Cessna (`lycoming-io-360-l2a`)
