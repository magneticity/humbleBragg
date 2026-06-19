# humbleBragg

An early-stage X-ray scattering simulator, starting with X-ray diffraction in simple powder geometries.

The first milestone is intentionally small and inspectable:

- define a unit cell and atom basis
- expand asymmetric-unit atoms using a small starter set of space groups
- choose an X-ray wavelength and 2theta range
- calculate Bragg peak positions and relative intensities
- render a simulated 1D XRD pattern
- show a visual unit-cell and sample orientation panel
- show an interactive 3D scattering-geometry panel

Atom rows use:

```text
Element x y z [B=value] [fp=value] [fpp=value]
```

For example, `Si 0 0 0 B=0.4 fp=-0.1 fpp=0.02`. Charged labels such as `Fe3+` are accepted and retained, but the current form factors are neutral-atom values.

Structure definition can be either a full basis or an asymmetric unit plus one of the currently supported space groups:

- `P1`
- `Pm-3m`
- `Fm-3m`
- `Fd-3m`

CIF import is supported for common unit-cell tags, H-M space-group tags, and `_atom_site` fractional-coordinate loops. If the CIF space group is supported, imported atom sites are treated as the asymmetric unit. Unsupported space groups are imported as `P1` with a warning.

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

## Deploy

For Cloudflare Pages, build a static deployment bundle:

```sh
npm run build
```

This writes a deployable site to `dist/`.

Recommended Cloudflare Pages settings:

- Framework preset: `None`
- Build command: `npm run build`
- Build output directory: `dist`

The repository also includes Cloudflare Pages Functions in `functions/` for COD-backed CIF search and import. When you deploy from Git on Pages, Cloudflare will pick these up automatically alongside the static `dist/` output. The app uses:

- `GET /api/cod-search?q=...` for formula/name search
- `GET /api/cod-cif?id=...` to fetch a selected CIF by COD id

If you run the app with a plain static server such as `python3 -m http.server`, the main simulator still works, but the COD search buttons will report that the backend is unavailable on that host.

## Current Scope

This version models kinematic XRD peak positions from a triclinic unit cell and estimates relative intensities from a structure factor. Atomic scattering uses neutral-atom form factors for H through U, interpolated over `sin(theta) / lambda`, with optional isotropic `B`, manual `f'`, and manual `f''` terms. A Lorentz-polarization correction can also be toggled for simulated pattern intensities. Intensities are still best treated as qualitative development output rather than quantitative refinement.

The setup separates sample mode from scan geometry. Modes are powder, textured powder, and single crystal. Scans currently include theta-2theta, where the scattering vector is along lab `z`; omega-2theta, where `omega` sets the incident angle to the lab `x-y` plane and the detector scans by `2theta` in the `x-z` plane; and an in-plane `phi-2theta_chi` scan. For the in-plane scan, `omega` is also the incident angle to the lab `x-y` plane, `theta` is the outgoing angle to the lab `x-y` plane, `phi` is solved as the sample rotation about lab `z` relative to the yaw setting for single crystals, and the detector azimuth is `theta_chi = 2theta_chi / 2`. Powder mode produces an ideal random-orientation response for the selected scan geometry. Textured powder mode uses orientation-distribution weighting for theta-2theta, omega-2theta, and in-plane scans: the selected crystal orientation defines the preferred orientation, mosaic spread is interpreted as the Gaussian angular spread in degrees, and each hkl is weighted by the probability of orienting its reciprocal-lattice vector into the measured scattering vector. Texture strength blends this oriented distribution with the uniform random-orientation limit, so 0% texture strength is equivalent to powder mode for the same scan. The 3D scattering-geometry scene is representative only; it is not yet a full Bragg-Brentano, Debye-Scherrer, or detector-specific instrument model.

Next physics steps:

- automatic energy-dependent anomalous corrections
- ion-specific form-factor coefficients
- full symmetry/space-group support
- robust multiplicity handling
- richer orientation-distribution functions and pole figures
- thin-film, GI-XRD, single-crystal, and detector geometries
