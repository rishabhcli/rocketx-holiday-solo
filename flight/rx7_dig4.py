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
    fc = telem.get("anomaly_code", "")
    fault = telem.get("has_active_fault", False)
    glaze = telem.get("auger_glaze_mm", 0.0)
    foul = telem.get("stack_fouling", 0.0)
    dust = telem.get("solar_dust_coat", 0.0)
    bit = telem.get("drill_bit_temp_k", 300.0)
    latched = telem.get("sel_latched", False)
    hot = mem.get("hot", 0)
    if T > 357.0:
        hot = 1
    elif T < 338.0:
        hot = 0
    mem["hot"] = hot
    d = mem.get("d", 0.3) + 0.008 * (343.0 - T)
    d = clamp(d, 0.03, 1.00)
    mem["d"] = d
    on = hot == 0 and not latched
    M = telem.get("inv_metals", 0.0)
    R = telem.get("inv_refined_rare", 0.0)
    E = telem.get("inv_rare_earths", 0.0)
    G = telem.get("inv_regolith", 0.0)
    W = telem.get("inv_water_ice", 0.0)
    cap = max(telem.get("storage_cap_t", 44.0), 44.0)
    used = telem.get("storage_used_t", 0.0)
    recipe = "fabricate_parts"
    target = "regolith"
    lo = 1000000000.0
    c = [["regolith", G / 3.2], ["rare_earths", (R + 0.3 * E) / 0.12]]
    P = telem.get("inv_structural_parts", 0.0)
    A = telem.get("inv_avionics", 0.0)
    if P < 9.0 * A + 60.0:
        c = [["regolith", G / 3.2], ["metals", M / 1.5], ["rare_earths", (R + 0.3 * E) / 0.12]]
    for x in c:
        if x[1] < lo:
            lo = x[1]
            target = x[0]
    n = mem.get("n", 0) + 1
    mem["n"] = n
    lim = lo * 1.25 + 3.0
    k = 0
    for x in c:
        if x[1] <= lim:
            k = k + 1
    if k > 1:
        j = n % k
        for x in c:
            if x[1] <= lim:
                if j == 0:
                    target = x[0]
                j = j - 1
    rest = lo > 0.05 * cap or used > 0.90 * cap
    bf = telem.get("battery_kwh", 1.0) / max(1.0, telem.get("battery_cap_kwh", 1.0))
    fk = telem.get("full_duty_draw_kw", 0.0)
    gk = telem.get("solar_gen_kw", 0.0)
    if fk > 1.0:
        d = min(d, clamp(0.97 * gk / fk, 0.05, 1.0))
    cmd = {"enabled": on, "duty_cycle": d if on else 0.0, "recipe": recipe, "extract_target": target}
    cmd["heater_kw"] = clamp((248.0 - T) * 4.0, 0.0, 60.0)
    cmd["coolant_loop"] = loop_sel(telem)
    cmd["edac_scrub"] = latched or telem.get("edac_seu_count", 0) > 0
    cmd["avionics_power_cycle"] = latched
    cmd["evade_conjunction"] = telem.get("in_conjunction", False)
    cmd["auto_repair"] = False
    cmd["repair_kw"] = 0.0
    cmd["cryocooler_kw"] = 0.0
    bk = 0.0
    if fc == "drilling_load" or glaze > 0.5:
        cmd["drill_rpm"] = -110.0
        bk = 35.0
    elif not on or rest:
        cmd["drill_rpm"] = 0.0
    elif bit > 560.0:
        cmd["drill_rpm"] = 60.0
    else:
        cmd["drill_rpm"] = 90.0
    cmd["purge_valve_open"] = fc == "electrochemical_stack" or foul > 0.3
    if cmd["purge_valve_open"]:
        bk = 50.0
    if T > 345.0:
        bk = min(bk, 10.0)
    cmd["bakeout_kw"] = bk
    dirty = fc == "solar_array" or dust > 0.1
    cmd["eds_dust_sweep_kw"] = 25.0 if dirty else 0.0
    cmd["gimbal_dither"] = dirty
    keep = 6.6 * telem.get("inv_lh2", 0.0) + 0.12 * cap
    lx = telem.get("inv_lox", 0.0)
    if lx > keep and used > 0.50 * cap:
        cmd["vent"] = {"lox": (lx - keep) * 0.4}
    return cmd
