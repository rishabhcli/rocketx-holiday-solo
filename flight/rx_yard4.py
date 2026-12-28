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
    if T > 356.0:
        hot = 1
    elif T < 336.0:
        hot = 0
    mem["hot"] = hot
    pr = telem.get("last_power_ratio", 1.0)
    bf = telem.get("battery_kwh", 1.0) / max(1.0, telem.get("battery_cap_kwh", 1.0))
    d = mem.get("d", 0.012)
    if pr < 0.97 or bf < 0.7:
        d = d * 0.8
    elif pr > 0.995 and bf > 0.9:
        d = d * 1.025 + 0.0002
    if T > 338.0:
        d = d * 0.85
    d = clamp(d, 0.003, 0.11)
    mem["d"] = d
    on = hot == 0 and not latched
    cap = max(telem.get("storage_cap_t", 44.0), 44.0)
    used = telem.get("storage_used_t", 0.0)
    target = "metals"
    rest = used > 0.95 * cap
    cmd = {"enabled": on, "duty_cycle": d if on else 0.0}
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
    lx = telem.get("inv_lox", 0.0)
    v = {}
    # ships take six tonnes of oxygen to one of hydrogen: what the stored hydrogen needs stays
    kx = max(0.02 * cap, 6.6 * telem.get("inv_lh2", 0.0))
    if lx > kx:
        v["lox"] = (lx - kx) * 0.5
    full = mem.get("full", 0)
    if used > 0.985 * cap:
        full = full + 1
    else:
        full = 0
    mem["full"] = full
    if full > 12:
        over = used - 0.94 * cap
        th = telem.get("inv_thorium_isotopes", 0.0)
        pg = telem.get("inv_pgms", 0.0)
        a = min(th, over)
        if a > 1.0:
            v["thorium_isotopes"] = a
        b = min(over - a, max(0.0, pg - 0.35 * cap))
        if b > 1.0:
            v["pgms"] = b
    if len(v) > 0:
        cmd["vent"] = v
    return cmd
