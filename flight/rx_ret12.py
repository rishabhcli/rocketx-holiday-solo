def loop_sel(telem):
    la = telem.get("loop_a_kpa", 240.0)
    lb = telem.get("loop_b_kpa", 240.0)
    if la < 200.0 and lb >= 200.0:
        return "loop_b"
    if lb < 200.0 and la >= 200.0:
        return "loop_a"
    return "dual"
def step_site(telem, mem):
    T = telem.get("bus_temp_k", 293.0)
    latched = telem.get("sel_latched", False)
    gen = telem.get("solar_gen_kw", 0.0)
    dust = telem.get("solar_dust_coat", 0.0)
    fc = telem.get("anomaly_code", "")
    cmd = {"enabled": False, "duty_cycle": 0.0}
    cool = 0.0
    fly = telem.get("in_transit", False)
    lean = fly and gen < 9.0
    if T < 325.0:
        cool = 0.80 * gen
    heat = 0.0
    if T < 262.0:
        cool = 0.92 * gen
    # a light ship far from the sun needs every watt on the cooler: one pump, no sweeping
    if lean and T < 300.0:
        cool = 0.97 * gen
    if T < 240.0:
        heat = clamp((240.0 - T) * 0.6, 0.0, 0.30 * gen)
        cool = max(0.0, 0.92 * gen - heat)
    hi = max(telem.get("lox_ullage_kpa", 110.0), telem.get("lh2_ullage_kpa", 110.0))
    ratio = telem.get("last_power_ratio", 1.0)
    lim = mem.get("lim", 3.0)
    hold = mem.get("hold", 0)
    if telem.get("in_transit", False):
        lim = 3.0
        hold = 0
    else:
        if ratio < 0.985:
            lim = max(0.0, lim * 0.5 - 0.5)
            hold = 6
        elif hold > 0:
            hold = hold - 1
        else:
            lim = min(32.0, lim + max(0.5, lim * 0.15))
        if hi > 115.0 and T < 312.0:
            cool = clamp(cool + min(0.3 * (hi - 115.0), lim), 0.0, 40.0)
        if T < 246.0:
            heat = max(heat, clamp((246.0 - T) * 0.8, 0.0, 0.3 * gen + lim))
    mem["lim"] = lim
    mem["hold"] = hold
    if T > 312.0:
        cool = cool * clamp((330.0 - T) / 18.0, 0.0, 1.0)
    # a light ship that leaves from close to the sun sits at 324 K with full batteries: the line above cut its cooler to 6 kW where the tanks need 7, and the hydrogen for the landing went through the relief valve. Once the pressure climbs the cooler keeps a floor, and gives way only when the bus is really hot
    if fly and not lean and hi > 114.0:
        cool = max(cool, min(0.6 * gen, 12.0) * clamp((352.0 - T) / 10.0, 0.0, 1.0))
    dirty = (dust > 0.05 or fc == "solar_array") and not (lean and dust < 0.25)
    cmd["eds_dust_sweep_kw"] = 25.0 if dirty else 0.0
    cmd["gimbal_dither"] = dirty
    if lean:
        # power is shared out in proportion to what is asked for. A cooler that asks for far more than there is leaves the electronics next to nothing: they stop warming the bus, and at 248 K the cooler does half as much work again. Below 244 K the electronics get their share back and warm it up
        k = clamp((T - 244.0) / 8.0, 0.0, 1.0)
        cool = 0.90 * gen + k * 25.0
        heat = 0.0
        if T < 236.0:
            cool = 0.5 * gen
            heat = 0.45 * gen
        cmd["coolant_loop"] = "stowed"
        if T > 266.0:
            cmd["coolant_loop"] = "loop_b"
            if telem.get("loop_b_kpa", 240.0) < 200.0:
                cmd["coolant_loop"] = "loop_a"
    cmd["cryocooler_kw"] = clamp(cool, 0.0, 118.0)
    cmd["heater_kw"] = heat
    if lean:
        pass
    elif T < 244.0:
        cmd["coolant_loop"] = "stowed"
    elif lean:
        cmd["coolant_loop"] = "stowed"
        if T > 256.0:
            cmd["coolant_loop"] = "loop_b"
            if telem.get("loop_b_kpa", 240.0) < 200.0:
                cmd["coolant_loop"] = "loop_a"
    else:
        cmd["coolant_loop"] = loop_sel(telem)
    cmd["edac_scrub"] = latched or telem.get("edac_seu_count", 0) > 0
    cmd["avionics_power_cycle"] = latched
    cmd["evade_conjunction"] = False
    cmd["auto_repair"] = False
    cmd["repair_kw"] = 0.0
    cmd["drill_rpm"] = 0.0
    cmd["bakeout_kw"] = 0.0
    cmd["purge_valve_open"] = False
    # what the landing cannot burn is dead weight: the engines take six tonnes of oxygen to one of hydrogen
    if fly:
        spare = telem.get("fuel_lox_t", 0.0) - 6.0 * telem.get("fuel_lh2_t", 0.0) - 150.0
        if spare > 60.0:
            cmd["vent"] = {"lox": min(spare, 1500.0)}
    return cmd
