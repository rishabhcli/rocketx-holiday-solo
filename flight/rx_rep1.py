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
    if T < 325.0:
        cool = 0.80 * gen
    heat = 0.0
    if T < 262.0:
        cool = 0.92 * gen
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
    dirty = dust > 0.05 or fc == "solar_array"
    cmd["eds_dust_sweep_kw"] = 25.0 if dirty else 0.0
    cmd["gimbal_dither"] = dirty
    cmd["cryocooler_kw"] = clamp(cool, 0.0, 118.0)
    cmd["heater_kw"] = heat
    if T < 244.0:
        cmd["coolant_loop"] = "stowed"
    else:
        cmd["coolant_loop"] = loop_sel(telem)
    cmd["edac_scrub"] = latched or telem.get("edac_seu_count", 0) > 0
    cmd["avionics_power_cycle"] = latched
    cmd["evade_conjunction"] = False
    fix = not telem.get("in_transit", False) and telem.get("health", 1.0) < 0.80 and ratio > 0.97 and T < 312.0
    cmd["auto_repair"] = True if fix else False
    cmd["repair_kw"] = 20.0 if fix else 0.0
    cmd["drill_rpm"] = 0.0
    cmd["bakeout_kw"] = 0.0
    cmd["purge_valve_open"] = False
    return cmd
