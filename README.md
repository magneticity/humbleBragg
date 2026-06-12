# humbleBragg

An early-stage X-ray scattering simulator, starting with X-ray diffraction in simple powder geometries.

The first milestone is intentionally small and inspectable:

- define a unit cell and atom basis
- expand asymmetric-unit atoms using a small starter set of space groups
- choose an X-ray wavelength and 2theta range
- calculate Bragg peak positions and relative intensities
- render a simulated 1D XRD pattern
- show a visual unit-cell and sample orientation panel

Atom rows use:

```text
Element x y z [B=value] [fp=value] [fpp=value]
```

For example, `Si 0 0 0 B=0.4 fp=-0.1 fpp=0.02`. Charged labels such as `Fe3+` are accepted and retained, but the current form-factor coefficients are neutral-atom coefficients.

Structure definition can be either a full basis or an asymmetric unit plus one of the currently supported space groups:

- `P1`
- `Pm-3m`
- `Fm-3m`
- `Fd-3m`

The symmetry expansion is intended as an early practical subset, not a full International Tables replacement.

In full-basis mode, the atom list is used exactly as entered. In asymmetric-unit mode, each listed site is expanded by the selected space group and symmetry-equivalent duplicates are merged. The app cannot yet infer whether chemically required inequivalent sites are missing, so missing asymmetric-unit sites produce an incomplete simulated structure rather than a validation error.

## Run

Serve the project directory and open the local URL:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then visit `http://127.0.0.1:8000/`.

## Test

```sh
npm test
```

## Current Scope

This version models kinematic XRD peak positions from a triclinic unit cell and estimates relative intensities from a simplified structure factor. Atomic scattering uses a small built-in neutral-atom form-factor table with optional isotropic `B`, manual `f'`, and manual `f''` terms, so intensities are useful for qualitative development rather than quantitative refinement.

Powder mode currently produces an ideal orientation-averaged intensity pattern versus `2theta`. The sketch is representative only; it is not yet a full Bragg-Brentano, Debye-Scherrer, or detector-specific instrument model.

Next physics steps:

- automatic energy-dependent anomalous corrections
- a full periodic-table form-factor database
- ion-specific form-factor coefficients
- full symmetry/space-group support
- robust multiplicity handling
- preferred orientation and texture distributions
- thin-film, GI-XRD, single-crystal, and detector geometries
