# humbleBragg

An early-stage X-ray scattering simulator, starting with X-ray diffraction in simple powder geometries.

The first milestone is intentionally small and inspectable:

- define a unit cell and atom basis
- choose an X-ray wavelength and 2theta range
- calculate Bragg peak positions and relative intensities
- render a simulated 1D XRD pattern
- show a visual unit-cell and sample orientation panel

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

This version models kinematic XRD peak positions from a triclinic unit cell and estimates relative intensities from a simplified structure factor. Atomic scattering factors are currently approximated by atomic number, so intensities are useful for qualitative development rather than quantitative refinement.

Next physics steps:

- energy-dependent atomic form factors
- symmetry/space-group support
- robust multiplicity handling
- preferred orientation and texture distributions
- thin-film, GI-XRD, single-crystal, and detector geometries
