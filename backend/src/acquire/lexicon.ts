/**
 * Topic lexicon: hand-written clue words for every syllabus topic, so the
 * sorting script can place a question the way a teacher would, without AI.
 *
 * Each topic has strong clues (a phrase that almost only appears in that
 * topic: "nernst equation", "bohr radius") and normal clues (words that point
 * there but also appear elsewhere: "cell", "orbit"). Clues are matched on the
 * normalised text (lower case, letters and digits only), as whole words; a
 * trailing "*" matches any ending ("isomer*" matches isomers, isomerism).
 *
 * Add clues freely: more clues make the script better. Keep strong clues
 * specific, or they pull questions into the wrong topic.
 */

export interface TopicClues {
  strong: string[];
  normal: string[];
}

const L = (strong: string, normal = ""): TopicClues => ({
  strong: strong
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  normal: normal
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
});

export const LEXICON: Record<string, TopicClues> = {
  // ───────────────────────── Physics, Class 12 ─────────────────────────
  "phy-coulombs-law": L(
    "coulomb s law, coulombs law, coulomb force, electrostatic force between, force between two charges, force between two point charges, superposition principle, permittivity of free space, quantisation of charge, quantization of charge, conservation of charge, charging by induction, charging by friction",
    "point charge*, two charges, like charges, unlike charges, repel*, attract*, electrostatic force, 9 x 10 9, k q1 q2, coulomb*, gold leaf, electroscope",
  ),
  "phy-electric-field-gauss": L(
    "gauss s law, gauss law, gaussian surface, electric flux, electric field lines, field lines, flux through, electric field intensity, electric field at a point, net flux, closed surface encloses",
    "electric field, flux, enclos*, field line*, n c, newton per coulomb, intensity",
  ),
  "phy-electric-dipole": L(
    "electric dipole, dipole moment, dipole in uniform field, torque on dipole, torque on a dipole, axial line, equatorial line, equatorial plane, broadside, dipole field",
    "dipole, torque, axial, equatorial, polar molecule*",
  ),
  "phy-charge-distributions": L(
    "linear charge density, surface charge density, volume charge density, infinite line charge, infinite plane sheet, uniformly charged sphere, charged spherical shell, infinite sheet, thin spherical shell, charged ring",
    "charge density, sheet, shell, line charge, ring, uniformly charged, lambda, sigma",
  ),
  "phy-electric-potential": L(
    "electric potential, potential difference, equipotential surface*, potential energy of a system of charges, potential due to a point charge, potential gradient, electron volt, potential energy of dipole, work done in moving a charge",
    "potential, equipotential, volt*, potential energy, work done, ev",
  ),
  "phy-capacitors": L(
    "capacitor*, capacitance, parallel plate capacitor, dielectric constant, energy stored in a capacitor, capacitors in series, capacitors in parallel, farad, van de graaff, polarisation of dielectric, dielectric slab",
    "dielectric, plates, farad*, microfarad, charged capacitor, battery disconnected, uf, pf",
  ),
  "phy-conductors-shielding": L(
    "electrostatic shielding, inside a conductor, conductor in electrostatic, field inside a conductor, charge resides on the surface, hollow conductor, faraday cage, surface of a conductor",
    "conductor*, shielding, hollow, cavity, earthed, grounded, excess charge",
  ),
  "phy-ohms-law-resistance": L(
    "ohm s law, ohms law, resistivity, drift velocity, mobility of electrons, colour code, color code, temperature coefficient of resistance, combination of resistors, resistors in series, resistors in parallel, equivalent resistance, relaxation time, current density, carbon resistor, superconduct*",
    "resistance, resistor*, ohm*, resistivity, conductivity, wire, drift, current density, mobility, rheostat, filament",
  ),
  "phy-kirchhoff-circuits": L(
    "kirchhoff*, wheatstone bridge, metre bridge, meter bridge, potentiometer, junction rule, loop rule, balanced bridge, null point, balancing length",
    "bridge, potentiometer, junction, loop, galvanometer shows no deflection, balance point, jockey",
  ),
  "phy-electrical-power": L(
    "joule heating, joule s law of heating, electrical energy, electric power, power dissipated, power consumed, kilowatt hour, kwh, heat produced in, rating of a bulb, bulb rated, electric heater, electric iron, fuse wire",
    "power, watt*, bulb*, heater, energy consumed, heat produced, kwh, units of electricity, appliance*",
  ),
  "phy-cells-emf": L(
    "internal resistance, emf of a cell, electromotive force, terminal voltage, terminal potential difference, cells in series, cells in parallel, grouping of cells, mixed grouping, lead acid",
    "emf, cell*, battery, terminal, internal, accumulator, dry cell",
  ),
  "phy-biot-savart-ampere": L(
    "biot savart, ampere s circuital law, amperes law, ampere circuital, magnetic field due to a straight wire, field at the centre of a circular loop, field at the center of a circular coil, solenoid, toroid, magnetic field inside a solenoid, mu0 i, long straight conductor",
    "magnetic field, solenoid, toroid, circular coil, circular loop, turns, centre of the coil, tesla, gauss, current carrying wire",
  ),
  "phy-lorentz-force": L(
    "lorentz force, force on a moving charge, charged particle in a magnetic field, cyclotron, velocity selector, crossed electric and magnetic field*, radius of the circular path of a charged, radius of circular path, helical path, qvb, q v b, cyclotron frequency, force on a current carrying conductor in a magnetic field",
    "charged particle, proton, alpha particle, enters, magnetic field, perpendicular to the field, helical, circular path, deuteron, radius of path",
  ),
  "phy-galvanometer": L(
    "moving coil galvanometer, galvanometer into an ammeter, galvanometer into a voltmeter, current sensitivity, voltage sensitivity, figure of merit, shunt resistance, converted into an ammeter, converted into a voltmeter, torque on a current loop, magnetic moment of a current loop",
    "galvanometer, shunt, ammeter, voltmeter, sensitivity, full scale deflection, coil, radial field",
  ),
  "phy-parallel-currents": L(
    "force between two parallel, parallel current carrying, two long parallel wires, definition of ampere, force per unit length, parallel conductors carrying",
    "parallel wire*, parallel conductor*, force per unit length, same direction, opposite direction, attract, repel, ampere",
  ),
  "phy-magnetic-materials": L(
    "diamagnetic, paramagnetic, ferromagnetic, magnetic susceptibility, curie temperature, curie s law, hysteresis, retentivity, coercivity, permanent magnet*, electromagnet*, relative permeability, domain*, soft iron",
    "susceptibility, permeability, magnetisation, magnetization, hysteresis, curie, steel, soft iron, domain",
  ),
  "phy-bar-magnet": L(
    "bar magnet, magnetic dipole moment, earth s magnetic field, earths magnetic field, angle of dip, magnetic declination, horizontal component of earth, magnetic meridian, neutral point*, pole strength, magnetic needle, compass needle, gauss s law in magnetism",
    "bar magnet, pole*, dip, declination, compass, needle, earth s magnetism, meridian, magnetic moment",
  ),
  "phy-faraday-lenz": L(
    "faraday s law, faradays law, lenz s law, lenzs law, electromagnetic induction, induced emf, induced current, magnetic flux, rate of change of flux, change in magnetic flux",
    "induced, induction, flux, lenz, faraday, magnet moved, coil, rate of change",
  ),
  "phy-inductance": L(
    "self inductance, mutual inductance, coefficient of self induction, coefficient of mutual induction, inductor, energy stored in an inductor, henry, back emf",
    "inductance, inductor*, henry, mutual, self induced, coil, solenoid",
  ),
  "phy-motional-emf": L(
    "motional emf, eddy current*, rod moving in a magnetic field, conducting rod, rotating rod, blv, b l v, ac generator, dynamo, metal rod slides, sliding rod",
    "motional, eddy, rod, sliding, rotating, generator, dynamo, rails",
  ),
  "phy-ac-circuits": L(
    "alternating current, lcr circuit, lcr series, series lcr, resonant frequency, resonance frequency, impedance, reactance, inductive reactance, capacitive reactance, phasor*, rms value, r m s, peak value, quality factor, q factor, phase difference between voltage and current",
    "ac, impedance, reactance, resonance, rms, phasor, phase, lcr, frequency, peak, sharpness",
  ),
  "phy-transformers": L(
    "transformer*, step up, step down, turns ratio, primary coil, secondary coil, primary winding, secondary winding, efficiency of a transformer, laminated core",
    "transformer, primary, secondary, turns, step up, step down, core, winding",
  ),
  "phy-lc-oscillations-power": L(
    "lc oscillation*, lc circuit, wattless current, power factor, average power, power in an ac circuit, choke coil, energy oscillat*",
    "power factor, wattless, lc, choke, oscillat*, average power",
  ),
  "phy-displacement-current": L(
    "displacement current, maxwell*, ampere maxwell, properties of electromagnetic waves, speed of electromagnetic waves, em waves are transverse, electromagnetic wave travel*",
    "displacement current, maxwell, electromagnetic wave*, em wave*, transverse, oscillating electric and magnetic",
  ),
  "phy-em-spectrum": L(
    "electromagnetic spectrum, x rays, x ray, gamma rays, ultraviolet, infrared, microwaves, radio waves, visible light, wavelength range, greenhouse effect, ozone layer absorbs",
    "spectrum, x ray*, gamma, ultraviolet, uv, infrared, ir, microwave*, radio, visible, wavelength",
  ),
  "phy-reflection-refraction": L(
    "concave mirror, convex mirror, concave lens, convex lens, focal length, mirror formula, lens formula, lens maker, refractive index, total internal reflection, critical angle, snell s law, snells law, prism, angle of deviation, minimum deviation, dispersion, optical fibre, optical fiber, power of a lens, apparent depth, real depth, magnification",
    "mirror, lens, focal, refraction, refractive, reflection, prism, image, object, dioptre, diopter, deviation, critical angle, optical fibre, mirage, rainbow",
  ),
  "phy-optical-instruments": L(
    "compound microscope, simple microscope, astronomical telescope, reflecting telescope, refracting telescope, magnifying power, resolving power, near point, far point, least distance of distinct vision, myopia, hypermetropia, presbyopia, human eye",
    "microscope, telescope, magnifying power, eyepiece, objective, eye, myopia, hypermetropia, near point",
  ),
  "phy-interference-diffraction": L(
    "young s double slit, youngs double slit, double slit, fringe width, interference, diffraction, single slit, coherent sources, constructive interference, destructive interference, bright fringe, dark fringe, central maximum, path difference",
    "interference, diffraction, fringe*, slit*, coherent, path difference, bright, dark, maxima, minima",
  ),
  "phy-huygens-polarisation": L(
    "huygens, huygen s principle, wavefront*, polarisation, polarization, polaroid*, brewster s angle, brewsters angle, malus law, malus s law, plane polarised, plane polarized, doppler effect in light",
    "wavefront, polaris*, polariz*, polaroid, brewster, malus, huygens",
  ),
  "phy-photoelectric-effect": L(
    "photoelectric effect, photoelectric emission, work function, threshold frequency, threshold wavelength, stopping potential, cut off potential, einstein s photoelectric equation, photoelectrons, photocell, photon energy, kinetic energy of photoelectrons, saturation current",
    "photoelectric, work function, threshold, stopping potential, photon*, photoelectron*, emission, metal surface, intensity of light",
  ),
  "phy-de-broglie": L(
    "de broglie, de broglie wavelength, matter wave*, wave nature of matter, davisson, germer, dual nature, wave particle duality, h mv, h p",
    "de broglie, matter wave*, wavelength associated, electron accelerated, momentum, davisson, germer, dual nature",
  ),
  "phy-bohr-model": L(
    "bohr model, bohr s model, bohr s postulate, bohr radius, radius of nth orbit, energy of electron in nth orbit, ionisation energy of hydrogen, ionization energy of hydrogen, energy level*, excited state, ground state, 13 6 ev, angular momentum of electron, stationary orbit*",
    "bohr, orbit*, energy level*, excited, ground state, hydrogen atom, quantum number, ionis*, ioniz*, 13 6",
  ),
  "phy-rutherford-spectra": L(
    "rutherford, alpha particle scattering, gold foil, distance of closest approach, impact parameter, hydrogen spectrum, lyman series, balmer series, paschen series, brackett, pfund, spectral series, rydberg",
    "rutherford, scattering, gold foil, nucleus, closest approach, impact parameter, lyman, balmer, paschen, spectral line*, rydberg",
  ),
  "phy-radioactivity-binding": L(
    "binding energy, mass defect, binding energy per nucleon, radioactiv*, half life, half life period, mean life, decay constant, alpha decay, beta decay, gamma decay, activity of a sample, becquerel, curie, nuclear force*, isotope*, isobar*, isotone*, nuclear density, nuclear radius",
    "nucleus, nuclei, nucleon*, half life, decay, radioactive, alpha, beta, gamma, isotope, mass defect, binding, amu, mev",
  ),
  "phy-fission-fusion": L(
    "nuclear fission, nuclear fusion, chain reaction, nuclear reactor, moderator, control rod*, critical mass, thermonuclear, energy of the sun, energy released in fission",
    "fission, fusion, reactor, moderator, chain reaction, uranium, thermonuclear, sun",
  ),
  "phy-diodes-logic": L(
    "logic gate*, and gate, or gate, nand gate, nor gate, not gate, xor gate, truth table, boolean, zener diode, light emitting diode, led, photodiode, solar cell, transistor*, npn, pnp, common emitter, amplifier",
    "gate*, truth table, boolean, zener, led, photodiode, solar cell, transistor, amplifier, digital, output y",
  ),
  "phy-pn-junction-rectifier": L(
    "p n junction, pn junction, depletion region, depletion layer, forward bias*, reverse bias*, half wave rectifier, full wave rectifier, rectifier, barrier potential, intrinsic semiconductor, extrinsic semiconductor, n type, p type, doping, energy band*, band gap, valence band, conduction band, holes",
    "junction, depletion, bias*, rectifier, semiconductor*, doping, doped, hole*, band gap, germanium, silicon, intrinsic, extrinsic",
  ),

  // ───────────────────────── Physics, Class 11 ─────────────────────────
  "phy11-units-dimensions": L(
    "dimension*, dimensional formula, dimensional analysis, dimensionally, si unit, s i unit, unit of, fundamental unit*, derived unit*, significant figure*, percentage error, relative error, absolute error, least count, vernier, screw gauge, parallax",
    "dimension*, unit*, error, significant, least count, vernier, screw gauge, measurement, mlt",
  ),
  "phy11-motion-line": L(
    "motion in a straight line, uniformly accelerated, equations of motion, velocity time graph, position time graph, displacement time graph, distance travelled in nth second, free fall, freely falling, dropped from a height, thrown vertically upward*, relative velocity, average speed, instantaneous velocity, retardation, deceleration",
    "velocity, acceleration, displacement, speed, distance, graph, falling, dropped, thrown up, retard*, uniform motion, straight line",
  ),
  "phy11-motion-plane": L(
    "projectile*, angle of projection, maximum height, horizontal range, time of flight, trajectory, uniform circular motion, centripetal acceleration, relative velocity of rain, river crossing, swimmer, resultant of vectors, unit vector, vector addition",
    "projectile, range, trajectory, circular motion, centripetal, angular speed, angular velocity, rain, river, boat, vector*, resultant, horizontal, thrown at an angle",
  ),
  "phy11-newton-laws": L(
    "newton s law*, newtons law*, newton s first law, newton s second law, newton s third law, law of inertia, inertia, impulse, conservation of linear momentum, recoil, friction, coefficient of friction, static friction, kinetic friction, limiting friction, angle of repose, free body diagram, tension in the string, atwood, lift accelerat*, banking of road*, centripetal force, pseudo force, apparent weight",
    "force, mass, friction, momentum, impulse, tension, pulley, string, lift, elevator, block, inclined plane, recoil, inertia, centripetal force, banking",
  ),
  "phy11-work-energy-power": L(
    "work energy theorem, work done by a force, kinetic energy, potential energy of a spring, gravitational potential energy, conservation of mechanical energy, elastic collision, inelastic collision, coefficient of restitution, power of an engine, power of a motor, spring constant, conservative force, horse power, horsepower",
    "work, energy, power, kinetic energy, potential energy, collision, elastic, inelastic, spring, joule, watt, pump, lifting, restitution",
  ),
  "phy11-rotation": L(
    "moment of inertia, radius of gyration, torque, angular momentum, conservation of angular momentum, centre of mass, center of mass, rolling without slipping, rolling motion, parallel axis theorem, perpendicular axis theorem, rotational kinetic energy, couple, angular acceleration, rigid body",
    "rotation*, rotating, moment of inertia, torque, angular momentum, centre of mass, center of mass, rolling, disc, ring, sphere, cylinder, axis, flywheel, gyration",
  ),
  "phy11-gravitation": L(
    "gravitation, universal law of gravitation, gravitational constant, acceleration due to gravity, variation of g, escape velocity, escape speed, orbital velocity, orbital speed, geostationary, satellite*, kepler*, gravitational potential, weightlessness, time period of a satellite",
    "gravity, gravitational, satellite, orbit*, planet*, earth, moon, kepler, escape, g at height, g at depth, weightless*",
  ),
  "phy11-solids-fluids": L(
    "young s modulus, youngs modulus, bulk modulus, shear modulus, modulus of rigidity, stress strain, hooke s law, hookes law, poisson s ratio, elastic limit, breaking stress, surface tension, capillary, capillarity, angle of contact, viscosity, terminal velocity, stokes law, stoke s law, bernoulli*, equation of continuity, pascal s law, archimedes, buoyant force, buoyancy, hydraulic, excess pressure",
    "stress, strain, elastic*, modulus, surface tension, capillary, viscosity, viscous, fluid, liquid, pressure, buoyan*, bernoulli, flow, density, float*, drop, bubble, terminal velocity",
  ),
  "phy11-heat": L(
    "specific heat, specific heat capacity, latent heat, calorimeter, calorimetry, thermal expansion, coefficient of linear expansion, coefficient of volume expansion, newton s law of cooling, newtons law of cooling, conduction, convection, radiation, stefan s law, stefan boltzmann, wien s law, wiens displacement, thermal conductivity, black body, blackbody, heat capacity, celsius, fahrenheit, kelvin",
    "heat, temperature, specific heat, latent, calori*, expansion, cooling, conduction, convection, radiat*, thermal, celsius, fahrenheit, kelvin, ice, steam, melting, boiling",
  ),
  "phy11-thermodynamics": L(
    "first law of thermodynamics, second law of thermodynamics, zeroth law, isothermal, adiabatic, isobaric, isochoric, carnot engine, carnot cycle, heat engine, refrigerator, coefficient of performance, efficiency of the engine, internal energy, cyclic process, pv diagram, p v diagram, entropy",
    "thermodynamic*, isothermal, adiabatic, isobaric, isochoric, carnot, engine, refrigerator, internal energy, work done by the gas, cyclic, entropy",
  ),
  "phy11-kinetic-theory": L(
    "kinetic theory, rms speed, root mean square speed, most probable speed, average speed of gas molecules, mean free path, degrees of freedom, law of equipartition, equipartition of energy, ideal gas equation, gas constant, avogadro, boyle s law, charles law, mean kinetic energy, cp cv, ratio of specific heats",
    "gas, molecule*, kinetic theory, rms, degrees of freedom, equipartition, ideal gas, boyle, charles, mean free path, monoatomic, monatomic, diatomic",
  ),
  "phy11-shm": L(
    "simple harmonic motion, shm, s h m, simple pendulum, spring mass system, time period of oscillation, amplitude of oscillation, damped oscillation*, forced oscillation*, resonance, seconds pendulum, restoring force, angular frequency of oscillation, phase of shm",
    "oscillat*, pendulum, harmonic, amplitude, time period, spring, restoring, periodic motion, vibrat*",
  ),
  "phy11-waves": L(
    "speed of sound, sound wave*, transverse wave*, longitudinal wave*, standing wave*, stationary wave*, node*, antinode*, harmonics, overtone*, fundamental frequency, organ pipe, open pipe, closed pipe, sonometer, beats, doppler effect, doppler, resonance tube, wave equation, wave number",
    "wave*, sound, frequency, wavelength, node, antinode, harmonic*, overtone, pipe, string, beat*, doppler, echo, pitch, loudness, sonar, ultrasonic",
  ),

  // ───────────────────────── Chemistry ─────────────────────────
  "chem-concentration-colligative": L(
    "colligative propert*, molality, molarity, mole fraction, normality, elevation in boiling point, elevation of boiling point, depression in freezing point, depression of freezing point, osmotic pressure, osmosis, reverse osmosis, ebullioscopic, cryoscopic, isotonic, hypertonic, hypotonic, ppm, mass percentage",
    "molal*, molar*, solution, solute, solvent, boiling point, freezing point, osmotic, concentration, colligative",
  ),
  "chem-raoult-ideal": L(
    "raoult s law, raoults law, ideal solution*, non ideal solution*, positive deviation, negative deviation, azeotrope*, vapour pressure of solution, vapor pressure of solution, relative lowering of vapour pressure, relative lowering of vapor pressure, henry s law, henrys law",
    "raoult, vapour pressure, vapor pressure, ideal, azeotrop*, deviation, henry, lowering",
  ),
  "chem-abnormal-molar-mass": L(
    "van t hoff factor, vant hoff factor, van t hoff, abnormal molar mass, abnormal molecular mass, degree of dissociation, degree of association, association of solute, dissociation of solute",
    "van t hoff, abnormal, association, dissociation, i value",
  ),
  "chem-cells-nernst": L(
    "nernst equation, electrochemical cell, galvanic cell, daniell cell, standard electrode potential, standard reduction potential, electrode potential, emf of the cell, cell potential, standard hydrogen electrode, salt bridge, gibbs energy and emf, electrochemical series, anode, cathode",
    "electrode, cell, emf, nernst, galvanic, anode, cathode, oxidation, reduction, salt bridge, e cell, e0, electrochemical",
  ),
  "chem-conductance": L(
    "molar conductivity, molar conductance, equivalent conductance, specific conductance, kohlrausch, limiting molar conductivity, conductivity cell, cell constant, siemens, conductance of electrolytic solution*, strong electrolyte*, weak electrolyte*",
    "conductivity, conductance, kohlrausch, siemens, cell constant, electrolyte*, dilution",
  ),
  "chem-electrolysis-batteries": L(
    "electrolysis, faraday s first law, faraday s second law, faradays law of electrolysis, electrochemical equivalent, primary battery, secondary battery, lead storage battery, dry cell, mercury cell, fuel cell, corrosion, rusting, galvanisation, galvanization, nickel cadmium",
    "electrolysis, faraday, deposited, battery, batteries, fuel cell, corrosion, rust*, galvanis*, galvaniz*",
  ),
  "chem-rate-order": L(
    "rate law, rate constant, order of reaction, order of a reaction, molecularity, zero order, first order, second order, half life of a reaction, integrated rate equation, pseudo first order, rate of reaction, rate expression, unit of rate constant",
    "rate, order, kinetics, molecularity, half life, rate constant, reaction rate, first order, zero order, concentration of reactant",
  ),
  "chem-arrhenius": L(
    "arrhenius equation, activation energy, temperature coefficient, effect of temperature on rate, collision theory, catalyst lowers, frequency factor, threshold energy, energy of activation",
    "activation energy, arrhenius, temperature, catalyst, collision, threshold energy, frequency factor",
  ),
  "chem-adsorption-colloids": L(
    "adsorption, physisorption, chemisorption, freundlich, langmuir, colloid*, sol, tyndall effect, brownian movement, brownian motion, coagulation, peptisation, peptization, emulsion*, micelle*, hardy schulze, dialysis, gold number, lyophilic, lyophobic, homogeneous catalysis, heterogeneous catalysis",
    "adsorption, adsorbent, colloid*, sol, tyndall, brownian, coagulation, emulsion, micelle, catalysis, gel",
  ),
  "chem-extraction-metals": L(
    "extraction of metals, metallurgy, froth flotation, roasting, calcination, smelting, refining, zone refining, electrolytic refining, ellingham diagram, blast furnace, leaching, ore*, gangue, flux, slag, van arkel, mond process, bauxite, haematite, cryolite",
    "ore, metallurgy, extraction, roasting, calcination, smelting, refining, gangue, slag, furnace, concentration of ore",
  ),
  "chem-group-15-16": L(
    "group 15, group 16, nitrogen family, oxygen family, ammonia, nitric acid, phosphine, phosphorus, white phosphorus, red phosphorus, pcl5, pcl3, oxoacids of phosphorus, sulphuric acid, sulfuric acid, contact process, ozone, sulphur dioxide, sulfur dioxide, allotropes of sulphur, haber process, ostwald process, chalcogen*",
    "nitrogen, phosphorus, ammonia, nitric, oxygen, sulphur, sulfur, ozone, sulphuric, sulfuric, chalcogen, pnictogen",
  ),
  "chem-group-17-18": L(
    "group 17, group 18, halogen*, noble gas*, interhalogen*, chlorine, bleaching powder, hydrogen chloride, xenon fluoride*, xef2, xef4, xef6, xenon, neon, argon, krypton, fluorine, iodine, bromine, oxoacids of chlorine",
    "halogen*, noble gas*, inert gas*, chlorine, fluorine, bromine, iodine, xenon, helium, neon, argon",
  ),
  "chem-group-15-18": L(
    "p block, p block elements, inert pair effect",
    "p block, group 15, group 16, group 17, group 18",
  ),
  "chem-transition-metals": L(
    "transition element*, transition metal*, d block, variable oxidation state*, coloured ions, colored ions, magnetic moment of, interstitial compound*, alloy formation, catalytic property, spin only magnetic moment, 3d series",
    "transition, d block, oxidation state*, colour*, color*, paramagnetic, catalyst, alloy, magnetic moment, zinc, copper, iron, chromium, manganese, scandium",
  ),
  "chem-lanthanoids-actinoids": L(
    "lanthanoid*, lanthanide*, actinoid*, actinide*, lanthanoid contraction, lanthanide contraction, f block, inner transition, misch metal",
    "lanthan*, actin*, f block, inner transition, cerium, thorium, uranium, contraction",
  ),
  "chem-kmno4-k2cr2o7": L(
    "potassium permanganate, potassium dichromate, kmno4, k2cr2o7, chromate dichromate, permanganate ion, dichromate ion, pyrolusite, chromite ore",
    "permanganate, dichromate, kmno4, k2cr2o7, mno4, cr2o7, chromate",
  ),
  "chem-werner-nomenclature": L(
    "werner s theory, werners theory, coordination number, iupac name of the complex, ligand*, denticity, bidentate, ambidentate, chelate*, primary valency, secondary valency, coordination entity, coordination sphere, counter ion, double salt, complex compound*",
    "coordination, complex, ligand*, werner, iupac name, en, edta, oxalato, ammine, aqua, cyano, chloro",
  ),
  "chem-vbt-cft": L(
    "valence bond theory, crystal field theory, crystal field splitting, crystal field stabilisation, crystal field stabilization, high spin, low spin, inner orbital complex, outer orbital complex, spectrochemical series, strong field ligand, weak field ligand, sp3d2, d2sp3, dsp2, octahedral complex, tetrahedral complex, square planar",
    "crystal field, cft, vbt, splitting, high spin, low spin, octahedral, tetrahedral, square planar, hybridisation, hybridization, spectrochemical, magnetic",
  ),
  "chem-isomerism-complexes": L(
    "geometrical isomerism in complex*, optical isomerism in complex*, linkage isomerism, ionisation isomerism, ionization isomerism, coordination isomerism, hydrate isomerism, solvate isomerism, fac mer, cis trans isomer* of complex*",
    "isomer*, linkage, ionisation isomer*, ionization isomer*, fac, mer, cis, trans, optical",
  ),
  "chem-sn1-sn2": L(
    "sn1, sn2, s n 1, s n 2, nucleophilic substitution, haloalkane*, alkyl halide*, elimination reaction, saytzeff, zaitsev, walden inversion, racemisation, racemization, finkelstein, swarts, wurtz reaction, chirality, enantiomer*, optical activity",
    "haloalkane, alkyl halide, nucleophil*, substitution, elimination, chiral, racemic, enantiomer, carbocation, inversion, leaving group",
  ),
  "chem-haloarenes": L(
    "haloarene*, aryl halide*, chlorobenzene, bromobenzene, ddt, chloroform, iodoform, freon*, carbon tetrachloride, sandmeyer, wurtz fittig, fittig reaction, dichloromethane, polyhalogen compound*",
    "haloarene, aryl halide, chlorobenzene, bromobenzene, chloroform, iodoform, freon, ddt, ccl4",
  ),
  "chem-alcohol-reactions": L(
    "alcohol*, ethanol, methanol, lucas test, lucas reagent, primary alcohol, secondary alcohol, tertiary alcohol, dehydration of alcohol*, hydroboration, oxidation of alcohol*, esterification, fermentation, denatured alcohol",
    "alcohol, ethanol, methanol, oh group, hydroxyl, dehydration, lucas, ester*, propanol, butanol",
  ),
  "chem-phenols": L(
    "phenol*, carbolic acid, reimer tiemann, kolbe s reaction, kolbe reaction, acidity of phenol*, picric acid, cumene, salicylic acid",
    "phenol, phenoxide, picric, cresol, catechol, salicyl*, kolbe, reimer",
  ),
  "chem-ethers": L(
    "ether*, williamson synthesis, williamson s synthesis, diethyl ether, anisole, methoxybenzene, crown ether",
    "ether, williamson, anisole, methoxy, ethoxy",
  ),
  "chem-carbonyl-reactions": L(
    "aldehyde*, ketone*, carbonyl group, nucleophilic addition, tollens reagent, tollen s reagent, fehling s solution, fehlings solution, schiff s reagent, 2 4 dnp, oxime*, hydrazone*, semicarbazone, acetal*, cyanohydrin, formaldehyde, acetaldehyde, acetone, benzaldehyde, silver mirror",
    "aldehyde, ketone, carbonyl, tollens, fehling, formaldehyde, acetaldehyde, acetone, benzaldehyde, silver mirror, c o",
  ),
  "chem-named-reactions": L(
    "aldol condensation, cannizzaro, cannizaro, clemmensen, wolff kishner, rosenmund, stephen reaction, etard, gattermann koch, friedel crafts, hell volhard zelinsky, hvz, crossed aldol, haloform reaction, named reaction*",
    "aldol, cannizzaro, clemmensen, wolff, kishner, rosenmund, stephen, etard, gattermann, friedel, crafts, zelinsky",
  ),
  "chem-carboxylic-acids": L(
    "carboxylic acid*, acidity of carboxylic, acetic acid, ethanoic acid, formic acid, methanoic acid, benzoic acid, decarboxylation, acid chloride*, acyl chloride*, anhydride*, ester hydrolysis, saponification",
    "carboxylic, cooh, acetic, ethanoic, formic, benzoic, acid strength, decarboxyl*, anhydride",
  ),
  "chem-amines": L(
    "amine*, primary amine, secondary amine, tertiary amine, basicity of amine*, hinsberg, carbylamine reaction, carbylamine, gabriel phthalimide, hoffmann bromamide, hofmann bromamide, aniline, methylamine, ethylamine, nitro compound*, isocyanide test",
    "amine, aniline, nh2, basicity, hinsberg, carbylamine, gabriel, hoffmann, hofmann, amide, nitrobenzene",
  ),
  "chem-diazonium": L(
    "diazonium salt*, diazotisation, diazotization, benzene diazonium chloride, coupling reaction, azo dye*, sandmeyer reaction, gattermann reaction",
    "diazonium, diazotis*, diazotiz*, azo, coupling, sandmeyer",
  ),
  "chem-carbs-proteins": L(
    "carbohydrate*, monosaccharide*, disaccharide*, polysaccharide*, glucose, fructose, sucrose, maltose, lactose, starch, cellulose, glycogen, glycosidic linkage, amino acid*, peptide bond, peptide linkage, protein*, primary structure, secondary structure, alpha helix, beta pleated, denaturation, zwitterion, reducing sugar*",
    "glucose, fructose, sucrose, starch, cellulose, sugar*, carbohydrate, amino acid, protein, peptide, denaturation, helix, zwitter*",
  ),
  "chem-enzymes-vitamins-na": L(
    "enzyme*, vitamin*, nucleic acid*, dna, rna, nucleotide*, nucleoside*, deoxyribose, ribose, base pairing, double helix, scurvy, rickets, beriberi, night blindness, hormone*, insulin, thyroxine",
    "enzyme, vitamin, dna, rna, nucleic, nucleotide, base, adenine, guanine, cytosine, thymine, uracil, deficiency, hormone",
  ),
  "chem-polymer-types": L(
    "polymer*, monomer*, addition polymer*, condensation polymer*, copolymer*, homopolymer*, nylon, nylon 6 6, nylon 66, bakelite, terylene, dacron, polythene, polyethylene, pvc, teflon, buna s, buna n, neoprene, natural rubber, vulcanisation, vulcanization, biodegradable polymer*, phbv, glyptal, melamine, orlon, polystyrene",
    "polymer, monomer, nylon, rubber, plastic, fibre, fiber, bakelite, teflon, pvc, polythene, vulcan*, elastomer",
  ),
  "chem-drugs-detergents": L(
    "analgesic*, antipyretic*, antibiotic*, antiseptic*, disinfectant*, tranquilizer*, tranquiliser*, antacid*, antihistamine*, antifertility, artificial sweetener*, saccharin, aspartame, food preservative*, soap*, detergent*, cleansing action, sodium benzoate, penicillin, aspirin, paracetamol",
    "drug*, medicine*, analgesic, antibiotic, antiseptic, antacid, sweetener, preservative, soap, detergent",
  ),
  "chem11-mole-concept": L(
    "mole concept, avogadro number, avogadro s number, number of moles, molar mass, empirical formula, molecular formula, limiting reagent, limiting reactant, stoichiometr*, percentage composition, law of definite proportion*, law of multiple proportion*, law of conservation of mass, gram atomic mass, gram molecular mass, 6 022 x 10 23, stp, ntp, 22 4 l",
    "mole*, avogadro, molar mass, empirical, molecular formula, stoichiometr*, limiting, grams of, litres at stp, liters at stp, percentage composition",
  ),
  "chem11-atom": L(
    "quantum number*, azimuthal quantum number, magnetic quantum number, spin quantum number, principal quantum number, aufbau, pauli exclusion, hund s rule, hunds rule, electronic configuration, orbital*, heisenberg uncertainty, uncertainty principle, node* in orbital*, radial node*, angular node*, subshell, isoelectronic, cathode rays, anode rays, thomson model",
    "orbital*, electron*, quantum number*, configuration, aufbau, pauli, hund, shell, subshell, spin, uncertainty, atomic number, mass number",
  ),
  "chem11-periodic-trends": L(
    "periodic table, periodic trend*, periodic propert*, ionisation enthalpy, ionization enthalpy, ionisation energy, ionization energy, electron gain enthalpy, electron affinity, electronegativity, atomic radius, atomic radii, ionic radius, ionic radii, metallic character, modern periodic law, mendeleev, diagonal relationship, s block, alkali metal*, alkaline earth metal*",
    "periodic, period, group, ionisation, ionization, electronegativ*, electron affinity, radius, radii, alkali, alkaline earth, mendeleev, metallic character",
  ),
  "chem11-bonds": L(
    "chemical bond*, ionic bond*, covalent bond*, coordinate bond*, hydrogen bond*, hybridisation, hybridization, vsepr, molecular orbital theory, bond order, bond length, bond angle, bond enthalpy, dipole moment of, resonance structure*, formal charge, sigma bond*, pi bond*, sp3, sp2, lone pair*, octet rule, lewis structure*, shape of the molecule, geometry of the molecule, paramagnetic o2, fajans",
    "bond*, hybridis*, hybridiz*, vsepr, lone pair, shape, geometry, molecular orbital, bond order, sigma, pi, sp, sp2, sp3, linear, trigonal, tetrahedral, polar, resonance, octet",
  ),
  "chem11-gases": L(
    "gas law*, boyle s law, charles law, charles s law, gay lussac, avogadro s law, ideal gas equation, real gas*, van der waals, compressibility factor, dalton s law of partial pressure*, partial pressure, graham s law, rate of diffusion, rate of effusion, critical temperature, liquefaction, intermolecular force*, london force*, root mean square velocity",
    "gas, pressure, volume, temperature, boyle, charles, partial pressure, diffusion, effusion, van der waals, real gas, ideal gas, liquefaction, intermolecular",
  ),
  "chem11-thermodynamics": L(
    "enthalpy, entropy, gibbs free energy, gibbs energy, hess s law, hess law, enthalpy of formation, enthalpy of combustion, enthalpy of neutralisation, enthalpy of neutralization, bond dissociation enthalpy, lattice enthalpy, spontaneous process, spontaneity, exothermic, endothermic, internal energy, extensive propert*, intensive propert*, state function*, born haber",
    "enthalpy, entropy, gibbs, spontaneous, exothermic, endothermic, delta h, delta s, delta g, heat of, hess, state function, extensive, intensive",
  ),
  "chem11-equilibrium-ionic": L(
    "chemical equilibrium, equilibrium constant, le chatelier, le chatelier s principle, kp and kc, kc, kp, reaction quotient, ionic equilibrium, ph of, ph value, poh, buffer solution*, buffer, solubility product, ksp, common ion effect, hydrolysis of salt*, degree of ionisation, degree of ionization, ostwald dilution, lewis acid*, lewis base*, bronsted, arrhenius acid*, conjugate acid, conjugate base, ionic product of water",
    "equilibrium, ph, buffer, ksp, solubility product, acid, base, conjugate, le chatelier, kc, kp, ionisation, ionization, hydrolysis, common ion",
  ),
  "chem11-redox": L(
    "redox reaction*, oxidation number, oxidation state of, oxidising agent, oxidizing agent, reducing agent, balancing redox, disproportionation, half reaction method, ion electron method, oxidant, reductant",
    "redox, oxidation number, oxidation state, oxidis*, oxidiz*, reduc*, oxidant, reductant, disproportionation, balanced equation",
  ),
  "chem11-goc": L(
    "iupac name, iupac nomenclature, inductive effect, mesomeric effect, resonance effect, hyperconjugation, electromeric effect, carbocation, carbanion, free radical*, electrophile*, nucleophile*, homolytic, heterolytic, structural isomerism, chain isomerism, position isomerism, functional isomerism, metamerism, tautomerism, lassaigne, kjeldahl, chromatography, distillation, sublimation, crystallisation, crystallization, purification of organic",
    "iupac, isomer*, inductive, hyperconjugation, carbocation, carbanion, radical, electrophile, nucleophile, organic, functional group, purification, chromatography, lassaigne",
  ),
  "chem11-hydrocarbons": L(
    "alkane*, alkene*, alkyne*, arene*, hydrocarbon*, aromatic*, aromaticity, huckel, benzene, markovnikov, anti markovnikov, peroxide effect, kharasch, ozonolysis, conformation*, newman projection, sawhorse, staggered, eclipsed, wurtz reaction, kolbe electrolysis, decarboxylation of sodium salt, electrophilic substitution, nitration, sulphonation, sulfonation, acetylene, ethylene, ethene, ethyne, methane, propene",
    "alkane, alkene, alkyne, benzene, aromatic, hydrocarbon, markovnikov, ozonolysis, conformation, ethene, ethyne, methane, propane, butane, double bond, triple bond",
  ),

  // ───────────────────────── Mathematics, Class 12 ─────────────────────────
  "math-relation-types": L(
    "reflexive, symmetric, transitive, equivalence relation, equivalence class*, relation on the set, relation r on, relation r defined, empty relation, universal relation, identity relation",
    "relation, reflexive, symmetric, transitive, equivalence, ordered pair*",
  ),
  "math-function-types": L(
    "one one, one to one, onto, bijective, injective, surjective, many one, into function, composition of functions, composite function, gof, fog, invertible function, inverse of a function, binary operation*, domain and range, range of the function, domain of the function",
    "function, one one, onto, bijective, injective, surjective, composition, gof, fog, domain, range, codomain, invertible, binary operation, f x",
  ),
  "math-inverse-trig-values": L(
    "principal value*, principal value branch, sin 1, cos 1, tan 1, cot 1, sec 1, cosec 1, csc 1, arcsin, arccos, arctan, inverse trigonometric, inverse trigonometry, sin inverse, cos inverse, tan inverse, cot inverse, sec inverse, cosec inverse",
    "inverse, principal, sin 1, cos 1, tan 1, cot 1, sec 1, arc",
  ),
  "math-inverse-trig-properties": L(
    "tan 1 x tan 1 y, 2 tan 1, sin 1 x cos 1 x, tan 1 x cot 1 x, properties of inverse trigonometric, domain of sin 1, domain of cos 1",
    "inverse, sin 1, cos 1, tan 1, identity, simplest form",
  ),
  "math-matrix-types-transpose": L(
    "transpose of a matrix, symmetric matrix, skew symmetric matrix, skew symmetric, diagonal matrix, scalar matrix, identity matrix, unit matrix, zero matrix, null matrix, row matrix, column matrix, square matrix, order of a matrix, order of the matrix, upper triangular, lower triangular, orthogonal matrix, idempotent, nilpotent, involutory",
    "matrix, matrices, transpose, symmetric, skew, diagonal, identity matrix, order, elements, a ij, aij",
  ),
  "math-matrix-operations": L(
    "matrix multiplication, product of matrices, product of two matrices, addition of matrices, scalar multiplication of a matrix, elementary row operation*, elementary transformation*, a 2, a2 5a, if a, matrix a, matrices a and b, ab ba, a b is defined",
    "matrix, matrices, product, multiplication, ab, ba, a 2, row operation*, elementary",
  ),
  "math-determinant-properties": L(
    "determinant, value of the determinant, properties of determinants, minor*, cofactor*, area of a triangle using determinant*, area of triangle with vertices, singular matrix, non singular, expansion of determinant, det a, a",
    "determinant, det, minor, cofactor, singular, expand*, vertices, area of triangle",
  ),
  "math-adjoint-inverse": L(
    "adjoint, adjoint of a matrix, adj a, adj, inverse of a matrix, inverse of matrix, a 1, system of linear equations, consistent, inconsistent, cramer s rule, cramers rule, matrix method, unique solution, infinitely many solutions, no solution",
    "adjoint, adj, inverse, a 1, system of equations, consistent, inconsistent, unique solution, cramer, linear equations",
  ),
  "math-continuity-differentiability": L(
    "continuity, continuous at, discontinuous, differentiability, differentiable at, point of discontinuity, removable discontinuity, left hand limit, right hand limit, lhl, rhl, rolle s theorem, rolles theorem, mean value theorem, lagrange s mean value, lagranges mean value",
    "continuous, continuity, differentiable, discontinu*, left hand, right hand, rolle, mean value theorem, lmvt, piecewise",
  ),
  "math-derivatives-rules": L(
    "chain rule, product rule, quotient rule, derivative of, differentiate with respect to, differentiation of, implicit differentiation, logarithmic differentiation, dy dx, d dx, derivative of x x, derivative of e x, derivative of log",
    "derivative, differentiat*, dy dx, d dx, chain rule, implicit, logarithmic",
  ),
  "math-second-derivatives": L(
    "second order derivative, second derivative, d2y dx2, d 2 y dx 2, y2, y, parametric form, parametric equations, x a cos, x at 2, x a t sin t, derivative of one function with respect to another",
    "second order, second derivative, d2y, parametric, parameter, y2, y",
  ),
  "math-rate-of-change": L(
    "rate of change, rate of increase, rate of decrease, increasing at the rate, decreasing at the rate, at the rate of, cm s, cm per second, how fast, rate at which",
    "rate, increasing at, decreasing at, per second, cm s, how fast, radius increasing, volume increasing",
  ),
  "math-maxima-minima": L(
    "maxima and minima, maximum value, minimum value, local maximum, local minimum, absolute maximum, absolute minimum, point of local maxima, point of local minima, first derivative test, second derivative test, critical point*, stationary point*, maximise, maximize, minimise, minimize, greatest value, least value",
    "maximum, minimum, maxima, minima, greatest, least, critical point, stationary, extreme, optimum, largest, smallest",
  ),
  "math-increasing-decreasing": L(
    "increasing function, decreasing function, strictly increasing, strictly decreasing, monotonic, monotonically, interval in which, intervals in which, increasing in the interval, decreasing in the interval, tangent*, normal*, equation of the tangent, equation of the normal, slope of the tangent, slope of the normal, approximation*, approximate value",
    "increasing, decreasing, monotonic, interval, tangent, normal, slope, approximat*, differential*",
  ),
  "math-integration-methods": L(
    "indefinite integral*, integration by parts, integration by substitution, substitution method, antiderivative, anti derivative, primitive, integral of, integrate, e x f x f x, integral e x",
    "integral, integrat*, dx, antiderivative, by parts, substitution, c, constant of integration",
  ),
  "math-partial-fractions": L(
    "partial fraction*, dx x 2 a 2, dx a 2 x 2, dx x 2 a 2, sqrt x 2 a 2, sqrt a 2 x 2, special integral*, standard integral*, integral of 1 x 2 a 2",
    "partial fraction*, x 2 a 2, a 2 x 2, sqrt, special integrals, quadratic denominator",
  ),
  "math-definite-integrals": L(
    "definite integral*, properties of definite integral*, limit of a sum, fundamental theorem of calculus, integral from 0 to, integral 0 to, integral from, 0 pi 2, 0 to pi 2, pi 2 0, 0 to 1, from 0 to, odd function, even function",
    "definite, limits, from 0, to pi, 0 pi, integral from, evaluate, odd function, even function, a 0",
  ),
  "math-area-under-curves": L(
    "area under the curve, area bounded by, area enclosed by, area of the region, area between the curves, area between two curves, region bounded by, bounded by the curve*, area of the ellipse, area of the circle, area enclosed",
    "area, bounded, enclosed, region, curves, parabola, ellipse, x axis, y axis, square units",
  ),
  "math-de-order-degree": L(
    "order and degree, order of the differential equation, degree of the differential equation, order of differential equation, degree of differential equation, formation of differential equation*, form the differential equation, family of curves, eliminating the arbitrary constant*, general solution, particular solution, arbitrary constants",
    "differential equation, order, degree, family of, arbitrary constant*, form the, formation",
  ),
  "math-de-solving": L(
    "variable separable, separation of variables, solution of the differential equation, solve the differential equation, solving differential equation*, general solution of",
    "differential equation, solution, solve, separable, dy dx, general solution, integrating",
  ),
  "math-linear-de": L(
    "linear differential equation, integrating factor, i f, homogeneous differential equation, dy dx py q, dy dx p x y q x, homogeneous equation, v x substitution, y vx",
    "integrating factor, linear, homogeneous, p x, q x, y vx, i f",
  ),
  "math-vector-basics": L(
    "position vector, unit vector, magnitude of a vector, magnitude of the vector, direction ratios of a vector, collinear vectors, section formula, addition of vectors, vector joining, components of a vector, equal vectors, zero vector, null vector, coinitial, triangle law, parallelogram law",
    "vector*, i j k, unit vector, magnitude, position vector, collinear, components, i 2j, 2i, j k",
  ),
  "math-dot-cross": L(
    "dot product, scalar product, cross product, vector product, scalar triple product, box product, projection of, angle between the vectors, angle between two vectors, area of parallelogram, area of the parallelogram, perpendicular vectors, orthogonal vectors, coplanar vectors, a b c, a x b, a b sin, a b cos",
    "dot, cross, scalar product, vector product, projection, angle between, perpendicular, orthogonal, parallelogram, coplanar, triple product",
  ),
  "math-direction-cosines": L(
    "direction cosine*, direction ratio*, l m n, cos alpha cos beta, l 2 m 2 n 2, makes angles alpha beta gamma, makes equal angles with the axes, angles with the coordinate axes",
    "direction cosine*, direction ratio*, l m n, axes, makes angle*, cos 2",
  ),
  "math-lines-planes": L(
    "equation of the plane, equation of a plane, equation of the line, cartesian equation, vector equation of the line, vector equation of the plane, intercept form, normal form of the plane, distance of the point from the plane, distance from the plane, angle between two planes, angle between the line and the plane, plane passing through, line passing through, foot of perpendicular, coplanar lines, image of the point in the plane",
    "plane*, line, x 1 2, cartesian, symmetric form, passing through, intercept, foot of perpendicular, perpendicular distance, normal to the plane",
  ),
  "math-skew-lines-distance": L(
    "skew lines, shortest distance between, shortest distance between the lines, shortest distance between two lines, distance between parallel lines, angle between two lines, angle between the lines, intersecting lines, lines intersect",
    "shortest distance, skew, angle between, lines, intersect*, parallel lines, three dimensional",
  ),
  "math-lpp-graphical": L(
    "corner point method, corner point*, feasible region, bounded region, unbounded region, optimal solution, optimal value, maximum value of z, minimum value of z, graphical method, iso profit, iso cost, objective function z",
    "feasible, corner point, optimal, objective function, z, constraints, lpp, linear programming, bounded, unbounded, maximise z, minimize z, maximize z",
  ),
  "math-lpp-formulation": L(
    "formulate the linear programming, formulation of lpp, decision variable*, non negative constraint*, non negativity, diet problem, manufacturing problem, transportation problem, allocation problem",
    "linear programming, formulate, decision variable*, constraint*, objective, profit, cost, diet, manufactur*, transport*, units of",
  ),
  "math-conditional-bayes": L(
    "conditional probability, bayes theorem, bayes theorem, bayes, theorem of total probability, total probability, p a b, p e f, given that, probability that it was, drawn from bag, urn, bag i, bag ii, box i, box ii, true positive, false positive",
    "conditional, bayes, given that, bag, urn, box, total probability, chosen at random, was from",
  ),
  "math-independent-events": L(
    "independent events, mutually exclusive, multiplication theorem of probability, multiplication rule, probability of both, probability of neither, at least one of them, p a and b, p a b p a p b, problem is solved, hits the target, will be alive",
    "independent, mutually exclusive, both, neither, at least one, solve the problem, hit the target, alive, together",
  ),
  "math-distributions": L(
    "random variable*, probability distribution, binomial distribution, bernoulli trial*, mean of the distribution, variance of the distribution, mean and variance, expected value, expectation, standard deviation of the random variable, poisson, success, trials, p x r",
    "random variable, distribution, binomial, bernoulli, mean, variance, expect*, trials, success, failure, p x",
  ),

  // ───────────────────────── Mathematics, Class 11 ─────────────────────────
  "math11-sets-venn": L(
    "venn diagram*, union of sets, intersection of sets, complement of a set, power set, subset*, proper subset, universal set, empty set, null set, finite set, infinite set, cardinal number, de morgan, a union b, a intersection b, number of elements in",
    "set*, subset, union, intersection, complement, venn, power set, universal, elements, n a, n b, both, neither, only",
  ),
  "math11-trig-functions": L(
    "trigonometric function*, trigonometric ratio*, trigonometric identit*, trigonometric equation*, general solution of the equation sin, compound angle*, multiple angle*, sub multiple angle*, sin a b, cos a b, tan a b, sin 2a, cos 2a, tan 2a, sin 3a, cos 3a, radian measure, degree measure, sin 2 x cos 2 x, period of the function, height and distance*, angle of elevation, angle of depression",
    "sin, cos, tan, cot, sec, cosec, trigonometr*, radian, degree, identity, angle of elevation, angle of depression, height, theta",
  ),
  "math11-complex-quadratic": L(
    "complex number*, imaginary part, real part, modulus of the complex, argument of the complex, conjugate of, iota, i 2 1, polar form, euler form, cube roots of unity, omega, quadratic equation*, roots of the equation, roots of the quadratic, discriminant, sum of the roots, product of the roots, nature of roots, alpha beta are the roots, alpha and beta are the roots",
    "complex, imaginary, real part, modulus, argument, conjugate, iota, z, omega, quadratic, roots, discriminant, alpha beta, x 2",
  ),
  "math11-pnc": L(
    "permutation*, combination*, number of ways, in how many ways, ways can, arrangements of the letters, arranged, factorial, npr, ncr, n p r, n c r, circular permutation*, selection, committee of, word* can be formed, digits can be formed, distinct",
    "ways, arrange*, select*, choose, permutation, combination, factorial, letters, word, committee, digits, number of",
  ),
  "math11-binomial": L(
    "binomial theorem, binomial expansion, expansion of, general term, middle term, term independent of x, coefficient of x, binomial coefficient*, pascal s triangle, pascals triangle, number of terms in the expansion",
    "binomial, expansion, term, coefficient, middle term, independent of x, general term, pascal",
  ),
  "math11-ap-gp": L(
    "arithmetic progression, geometric progression, harmonic progression, a p, g p, h p, common difference, common ratio, nth term, sum of n terms, sum of first n terms, sum to infinity, infinite gp, arithmetic mean, geometric mean, harmonic mean, am gm, sum of the series, sequence*, series, sum of squares of first n, sum of cubes of first n",
    "progression, ap, gp, hp, series, sequence, nth term, sum of, common difference, common ratio, mean, terms",
  ),
  "math11-lines": L(
    "slope of the line, slope of a line, equation of the straight line, equation of a straight line, straight line*, slope intercept form, point slope form, two point form, intercept form, normal form, distance of a point from a line, distance between parallel lines, angle between two lines, perpendicular lines, parallel lines, collinear points, area of the triangle formed by, x intercept, y intercept, inclination of the line, section formula, midpoint, distance formula, locus",
    "slope, line, straight line, intercept, gradient, perpendicular, parallel, collinear, distance, midpoint, coordinates, locus, x axis, y axis, origin",
  ),
  "math11-conics": L(
    "conic section*, circle, parabola, ellipse, hyperbola, focus, foci, directrix, eccentricity, latus rectum, vertex of the parabola, centre of the circle, center of the circle, radius of the circle, equation of the circle, major axis, minor axis, transverse axis, conjugate axis, x 2 y 2",
    "circle, parabola, ellipse, hyperbola, focus, foci, directrix, eccentricity, latus rectum, vertex, axis, conic, radius, centre, center",
  ),
  "math11-limits": L(
    "limit of, limits, lim x, lim, x tends to, x approaches, as x 0, as x, x 0, l hospital, l hopital, sin x x, lim x 0, derivative from first principle, first principle, derivative of the function at",
    "limit, lim, tends to, approaches, x 0, first principle, sin x x, lhospital, hospital",
  ),
  "math11-statistics": L(
    "mean deviation, standard deviation, variance, coefficient of variation, mean of the data, median of the data, mode of the data, grouped data, frequency distribution, class interval*, measures of dispersion, range of the data, arithmetic mean of the observations, observations",
    "mean, median, mode, deviation, variance, standard deviation, observation*, data, frequency, dispersion, class interval",
  ),

  // ───────────────────────── General aptitude ─────────────────────────
  "apt-series": L(
    "series completion, next number in the series, next term in the series, missing number in the series, missing term, find the missing, complete the series, wrong number in the series, find the wrong number, which number will replace the question mark, letter series, number series, alphanumeric series, what comes next, which comes next",
    "series, next, missing, sequence, wrong number, replace the question mark, comes next, pattern",
  ),
  "apt-analogy-odd-one": L(
    "odd one out, odd man out, find the odd, which one is different, does not belong, analogy, analogous, related in the same way, is related to, is to, same relationship, select the related word, related pair, similar relationship, classification",
    "odd, different, does not belong, related, analogy, relationship, pair, similar, classification, group",
  ),
  "apt-coding-decoding": L(
    "coding decoding, coded as, is coded as, code language, in a certain code, written as, is written as, how will be coded, how is coded, how will be written, decode, encoded",
    "code, coded, coding, written as, language, decode, certain code",
  ),
  "apt-blood-relations": L(
    "blood relation*, how is related to, how is a related to, how is x related to, pointing to a, pointing to a photograph, pointing to a man, pointing to a woman, introducing a, only son of, only daughter of, mother s brother, father s sister, maternal uncle, paternal uncle, grandfather, grandmother, brother in law, sister in law, father in law, mother in law, nephew, niece, cousin, son in law, daughter in law",
    "father, mother, brother, sister, son, daughter, uncle, aunt, husband, wife, grand*, nephew, niece, cousin, related, relation, family",
  ),
  "apt-direction-sense": L(
    "direction sense, which direction, in which direction, facing north, facing south, facing east, facing west, turns left, turns right, turned left, turned right, walks towards north, walks towards south, walks towards east, walks towards west, how far is he from, starting point, north east, north west, south east, south west, shadow",
    "north, south, east, west, left, right, turn*, walk*, facing, direction, starting point, distance from, km, shadow",
  ),
  "apt-syllogisms": L(
    "syllogism*, all are, some are, no are, some are not, conclusions follow, only conclusion i follows, only conclusion ii follows, both conclusions follow, neither conclusion follows, either i or ii follows",
    "all, some, no, conclusion*, follow*, statement*, definitely",
  ),
  "apt-statements": L(
    "statement and assumption*, statements and assumptions, statement and conclusion*, statements and conclusions, statement and argument*, course of action, courses of action, cause and effect, assumption is implicit, implicit in the statement, strong argument, weak argument, inference*",
    "statement*, assumption*, conclusion*, argument*, implicit, course of action, inference, cause, effect",
  ),
  "apt-clocks-calendars": L(
    "angle between the hands, hands of a clock, hands of the clock, minute hand, hour hand, clock gains, clock loses, mirror image of the clock, day of the week, what day of the week, leap year, odd days, calendar for the year, calendar of the year, same calendar",
    "clock, hands, minute hand, hour hand, o clock, gains, loses, day, week, monday, tuesday, wednesday, thursday, friday, saturday, sunday, leap year, calendar, odd days",
  ),
  "apt-seating-puzzles": L(
    "seating arrangement, sitting in a row, sitting in a circle, sitting around a circular table, sitting around a round table, seated in a row, facing the centre, facing the center, immediate left, immediate right, sits second to the right, sits to the left of, puzzle, arrangement of persons, floor puzzle, ranking, rank from the top, rank from the bottom, position from the left, position from the right",
    "sitting, seated, row, circle, circular, table, left of, right of, between, facing, centre, center, puzzle, arrangement, rank*, position, floor",
  ),
  "apt-time-work": L(
    "time and work, can do a piece of work, can complete a work, can finish a work, can do a work, working together, work together, together they can, in how many days, pipes and cisterns, pipe can fill, pipe can empty, fill the tank, empty the tank, men can do, women can do, efficiency",
    "work, days, together, complete, finish, pipe*, cistern, tank, fill, empty, men, women, efficien*, job",
  ),
  "apt-time-distance": L(
    "time speed and distance, speed of the train, length of the train, train crosses, train passes, crosses a platform, crosses a pole, crosses a man, crosses a bridge, relative speed, average speed, upstream, downstream, speed of the boat, speed of the stream, speed of the current, km hr, km h, kmph, m s",
    "speed, distance, time, train, platform, pole, bridge, boat, stream, upstream, downstream, km, hours, km h, km hr, kmph, car, cyclist, journey",
  ),
  "apt-percentages": L(
    "percentage, per cent, percent, what percent, increased by, decreased by, increase of, decrease of, percentage increase, percentage decrease, population increases, of a number is, x of y",
    "percent*, per cent, increase*, decrease*, population, salary, marks, votes, of the number, expenditure",
  ),
  "apt-ratio-mixture": L(
    "ratio and proportion, ratio of, in the ratio, are in the ratio, mean proportional, third proportional, fourth proportional, compound ratio, duplicate ratio, mixture, alligation, milk and water, mixed in the ratio, partnership, divided in the ratio, share of",
    "ratio, proportion, mixture, alligation, milk, water, mixed, partnership, share, divided, part*",
  ),
  "apt-profit-loss": L(
    "profit and loss, cost price, selling price, marked price, list price, profit percent, loss percent, gain percent, profit of, loss of, gain of, discount, successive discount*, sold at a profit, sold at a loss, sold for, bought for, trader, shopkeeper, dishonest dealer",
    "profit, loss, gain, cost price, selling price, cp, sp, marked price, discount, sold, bought, shopkeeper, trader, dealer, article",
  ),
  "apt-interest": L(
    "simple interest, compound interest, rate of interest, rate per annum, principal, amount after, compounded annually, compounded half yearly, compounded quarterly, sum of money, at the rate of, per annum, p a, si, ci, difference between compound interest and simple interest",
    "interest, principal, rate, per annum, annum, compounded, sum, amount, years, si, ci, invest*, deposit*, loan, borrow*",
  ),
  "apt-averages-ages": L(
    "average of, the average, average age, average weight, average marks, average score, mean of, present age, ages of, age of the father, age of the son, years ago, years hence, after years, sum of the ages, ratio of the ages",
    "average, mean, age, ages, years ago, years hence, older, younger, born, present age, father, son, weight, marks, runs",
  ),
  "apt-number-system": L(
    "number system, divisible by, divisibility, remainder when, is divided by, unit digit, units digit, unit s place, hcf, lcm, h c f, l c m, highest common factor, least common multiple, greatest common divisor, gcd, prime number*, composite number*, even number*, odd number*, factors of, multiple of, simplification, simplify, square root, cube root, bodmas, surds, indices, exponents, decimal, fraction",
    "number*, divisible, divided, remainder, digit*, hcf, lcm, prime, factor*, multiple, simplify, square root, cube root, sum of, product of, smallest, largest, value of, fraction, decimal",
  ),
  "apt-mensuration": L(
    "area of the rectangle, area of a rectangle, area of the square, area of a square, area of the triangle, area of a triangle, area of the circle, area of a circle, perimeter of, circumference of, volume of the cube, volume of a cube, volume of the cylinder, volume of a cylinder, volume of the cone, volume of the sphere, surface area, curved surface area, total surface area, cuboid, hemisphere, frustum, diagonal of a square, diagonal of a rectangle, rhombus, trapezium, parallelogram",
    "area, perimeter, circumference, volume, surface, cube, cuboid, cylinder, cone, sphere, hemisphere, rectangle, square, triangle, circle, radius, diameter, length, breadth, height, cm, m 2, cm 2",
  ),
  "apt-tables-charts": L(
    "data interpretation, study the table, study the following table, study the graph, study the following graph, study the bar graph, study the pie chart, pie chart, bar graph, line graph, the table below, the following table shows, the graph below, given table, given graph",
    "table, graph, chart, pie, bar, data, shown, given below, study the",
  ),

  // ───────────────────────── General knowledge ─────────────────────────
  "gk-current-events": L(
    "recently, recently launched, recently announced, was recently, in 2023, in 2024, in 2025, in 2026, latest, current, newly appointed, appointed as the, has been appointed, won the, awarded the, nobel prize, world cup, olympic*, summit, g20, brics, theme of, world day, international day",
    "recent*, 2023, 2024, 2025, 2026, appointed, award*, winner, won, launched, prize, summit, current, new",
  ),
  "gk-geography-maritime": L(
    "capital of, largest ocean, longest river, highest mountain, highest peak, largest desert, largest country, smallest country, situated on the bank*, located on the bank*, which river, which ocean, which sea, strait*, gulf of, bay of bengal, arabian sea, indian ocean, pacific ocean, atlantic ocean, equator, tropic of cancer, tropic of capricorn, latitude, longitude, international date line, prime meridian, canal, suez canal, panama canal, land of the rising sun, land of the midnight sun, currency of, continent*, island*, volcano*, earthquake*, monsoon*, plateau, peninsula",
    "river, ocean, sea, mountain, peak, desert, country, capital, continent, island, lake, strait, canal, gulf, bay, latitude, longitude, equator, tropic, climate, monsoon, located, situated, largest, longest, highest, currency",
  ),
  "gk-maritime-india": L(
    "major port*, port of, indian navy, indian coast guard, shipping corporation of india, directorate general of shipping, dg shipping, sagarmala, ship building, shipbuilding, shipyard, cochin shipyard, mazagon dock, jawaharlal nehru port, jnpt, kandla, deendayal port, mumbai port, chennai port, visakhapatnam port, paradip, haldia, mormugao, tuticorin, v o chidambaranar, ennore, kamarajar, imo, international maritime organisation, international maritime organization, solas, marpol, stcw, merchant navy, indian maritime university, imu, plimsoll line, load line, knot, nautical mile, lighthouse, sea trial, aircraft carrier, ins vikrant, ins vikramaditya, ins",
    "port, ship*, navy, naval, maritime, harbour, harbor, coast*, seafarer*, vessel*, cargo, container, dock, imo, sailor*, mariner*, marine, nautical, knot*, ins",
  ),
  "gk-science-general": L(
    "vitamin c, deficiency of, deficiency disease*, caused by, blood group*, red blood cell*, white blood cell*, human body, largest organ, largest gland, smallest bone, longest bone, chemical name of, chemical formula of, common name of, unit of measurement, si unit of, instrument used to measure, used to measure, invented by, discovered by, inventor of, father of, photosynthesis, chlorophyll, which gas, which vitamin, which metal, which planet, solar system, planet*, the sun, galaxy",
    "body, blood, disease, deficiency, vitamin, gland, organ, bone, cell*, gas, metal, element, planet, sun, moon, invented, discovered, instrument, measure*, unit, scientist, plant*, animal*, bacteria, virus",
  ),
  "gk-history-polity": L(
    "constitution of india, indian constitution, fundamental right*, fundamental dut*, directive principle*, article 21, article 370, preamble, parliament, lok sabha, rajya sabha, president of india, prime minister of india, vice president, governor, chief minister, supreme court, high court, election commission, amendment, panchayati raj, mughal*, battle of, treaty of, founded by, founder of, freedom struggle, independence movement, quit india, non cooperation, civil disobedience, dandi march, salt satyagraha, indian national congress, harappa*, indus valley, vedic, maurya*, gupta*, ashoka, akbar, shivaji, governor general, viceroy, first woman, first indian, full form, stands for, abbreviation",
    "constitution, article, parliament, president, prime minister, minister, supreme court, election, amendment, rights, battle, treaty, empire, dynasty, king, emperor, ruler, founded, founder, movement, independence, freedom, british, mughal, ancient, medieval, history, first, full form",
  ),

  // ───────────────────────── English ─────────────────────────
  "eng-reading-passages": L(
    "read the passage, read the following passage, passage given below, according to the passage, according to the author, the author of the passage, the passage suggests, the passage implies, title of the passage, central idea of the passage, main idea of the passage, in the passage, the writer",
    "passage, author, writer, paragraph, according to, implies, suggests, title, tone, main idea, central idea",
  ),
  "eng-cloze-test": L(
    "cloze test, cloze, in the following passage some of the words have been left out, fill in the numbered blanks, blanks numbered, numbered blank*, passage with blanks, for each blank",
    "passage, blank*, numbered, left out, cloze",
  ),
  "eng-subject-verb": L(
    "subject verb agreement, subject verb concord, agreement of the verb, verb agrees with, neither nor, either or, each of the, one of the, along with, as well as, together with, a number of, the number of",
    "agreement, agree*, concord, singular, plural, verb, subject",
  ),
  "eng-voice-speech": L(
    "active voice, passive voice, change the voice, change into passive, change into active, direct speech, indirect speech, reported speech, narration, direct to indirect, indirect to direct, he said that, she said that, said to, told that, asked whether, asked if",
    "voice, passive, active, speech, direct, indirect, reported, narration, said, told, asked",
  ),
  "eng-parts-of-speech": L(
    "part of speech, parts of speech, noun, pronoun, adjective, adverb, conjunction*, interjection, gerund, participle, infinitive, which part of speech, underlined word is a, the word is used as, collective noun, abstract noun, proper noun, comparative degree, superlative degree, degree of comparison",
    "noun, pronoun, adjective, adverb, conjunction, interjection, verb, gerund, participle, infinitive, comparative, superlative, degree",
  ),
  "eng-tenses": L(
    "tense*, present perfect, past perfect, future perfect, present continuous, past continuous, simple past, simple present, present perfect continuous, past perfect continuous, correct form of the verb, correct tense, appropriate form of the verb, has been, had been, will have, would have",
    "tense, verb form, form of the verb, perfect, continuous, past, present, future, has, had, will",
  ),
  "eng-articles-prepositions": L(
    "article*, a an the, appropriate article, correct article, preposition*, appropriate preposition, correct preposition, suitable preposition, fill in the blank with the correct preposition, fill in the blank with a suitable preposition",
    "article, preposition, a, an, the, in, on, at, by, for, with, of, into, onto, since",
  ),
  "eng-idioms": L(
    "idiom*, idiomatic, meaning of the idiom, meaning of the phrase, idioms and phrases, proverb*, figurative, to beat about the bush, a piece of cake, once in a blue moon, spill the beans, bite the bullet, break the ice, cry over spilt milk, hit the nail, under the weather, red letter day, white elephant, at the eleventh hour, apple of one s eye, by hook or by crook, in hot water, to burn the midnight oil, to let the cat out of the bag, a bolt from the blue, to turn a deaf ear, to make both ends meet",
    "idiom, phrase, proverb, meaning, figurative, expression",
  ),
  "eng-phrasal-verbs": L(
    "phrasal verb*, put up with, look down upon, look after, look into, give up, give in, give away, call off, put off, put on, take after, take off, take over, bring up, break down, break out, carry on, carry out, come across, get along, get over, run out of, turn down, turn up, set off, set up, make out, go through, look up to, keep up with",
    "phrasal, put up, look after, give up, call off, put off, take after, bring up, break down, carry out, come across, turn down, set off, make out",
  ),
  "eng-error-spotting": L(
    "spot the error, spotting error*, find the error, identify the error, part of the sentence which has an error, which part has an error, the part that contains an error, error in the sentence, no error, grammatical error, find out which part",
    "error, mistake, incorrect, part, no error, grammatical, wrong",
  ),
  "eng-sentence-improvement": L(
    "sentence improvement, improve the sentence, improvement of the sentence, which of the following phrases should replace, replace the underlined part, replace the bold part, no improvement, no improvement needed, best replaces, most appropriate replacement, correct the sentence, rewrite the sentence correctly, grammatically correct sentence, choose the correct sentence, which sentence is correct",
    "improve*, replace, underlined, bold, no improvement, correct, rewrite, grammatically",
  ),
  "eng-fill-blanks": L(
    "fill in the blank*, fill the blank*, complete the sentence, choose the word that best fills, choose the correct word to fill, select the most appropriate word to fill, appropriate word, suitable word, most appropriate option to fill, best fits the blank, sentence completion",
    "blank*, fill, complete, appropriate, suitable, best fits, choose the word, sentence completion",
  ),
  "eng-para-jumbles": L(
    "rearrange, re arrange, jumbled, para jumble*, parajumble*, correct order, proper sequence, logical sequence, coherent paragraph, sentence rearrangement, arrange the parts, arrange the sentences, p q r s",
    "arrange, order, sequence, jumbled, coherent, p q r s, parts",
  ),
  "eng-synonyms-antonyms": L(
    "synonym*, antonym*, similar in meaning, same meaning, opposite in meaning, opposite meaning, nearest in meaning, closest in meaning, most similar in meaning, most opposite in meaning, word which is opposite, word nearest in meaning",
    "synonym, antonym, opposite, similar, same meaning, nearest, closest, meaning",
  ),
  "eng-word-meaning": L(
    "meaning of the word, meaning of the underlined word, meaning of the given word, the word means, which word means, word that best expresses the meaning, choose the word nearest in meaning to the underlined word, choose the meaning, what does the word, what is the meaning of",
    "meaning, means, word, underlined, expresses, definition, sense",
  ),
  "eng-one-word": L(
    "one word substitution, one word substitute, one word for, single word for, substitute a single word, replace with one word, a person who, one who, the study of, a place where, an animal that, a government by, a fear of, the killing of, a speech made, a life history, a list of, that which cannot",
    "one word, single word, substitut*, a person who, one who, study of, place where, fear of, killing of, government by",
  ),
  "eng-spelling": L(
    "correctly spelt, correctly spelled, correct spelling, wrongly spelt, wrongly spelled, incorrectly spelt, incorrectly spelled, misspelt, misspelled, spelling, commonly confused word*, homophone*, homonym*",
    "spelt, spelled, spelling, misspel*, homophone, homonym, confused",
  ),
};
