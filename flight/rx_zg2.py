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
    foul = telem.get("stack_fouling", 0.0)
    dust = telem.get("solar_dust_coat", 0.0)
    latched = telem.get("sel_latched", False)
    hot = mem.get("hot", 0)
    if T > 352.0:
        hot = 1
    elif T < 332.0:
        hot = 0
    mem["hot"] = hot
    d = mem.get("d", 0.6) + 0.012 * (334.0 - T)
    d = clamp(d, 0.05, 1.0)
    fk = telem.get("full_duty_draw_kw", 0.0)
    gk = telem.get("solar_gen_kw", 0.0) + telem.get("nuclear_gen_kw", 0.0)
    bp = telem.get("battery_pct", 1.0)
    if bp > 1.5:
        bp = bp / 100.0
    if fk > 1.0:
        lim = 0.99 * gk / fk
        if bp > 0.6:
            lim = lim + 0.10
        if bp < 0.25:
            lim = lim * 0.8
        d = min(d, clamp(lim, 0.05, 1.0))
    mem["d"] = d
    on = hot == 0 and not latched
    cmd = {"enabled": on, "duty_cycle": d if on else 0.0, "drill_rpm": 0.0}
    cmd["heater_kw"] = clamp((250.0 - T) * 4.0, 0.0, 60.0)
    cmd["coolant_loop"] = loop_sel(telem)
    cmd["edac_scrub"] = latched or telem.get("edac_seu_count", 0) > 0
    cmd["avionics_power_cycle"] = latched
    cmd["evade_conjunction"] = telem.get("in_conjunction", False) or telem.get("collision_risk_pct", 0.0) > 12.0
    cmd["auto_repair"] = False
    cmd["repair_kw"] = 0.0
    cmd["cryocooler_kw"] = 0.0
    cmd["purge_valve_open"] = fc == "electrochemical_stack" or foul > 0.3
    bk = 0.0
    if cmd["purge_valve_open"]:
        bk = 40.0
    cmd["bakeout_kw"] = bk
    dirty = fc == "solar_array" or dust > 0.08
    cmd["eds_dust_sweep_kw"] = 20.0 if dirty else 0.0
    cmd["gimbal_dither"] = dirty
    cap = max(telem.get("storage_cap_t", 65.0), 65.0)
    used = telem.get("storage_used_t", 0.0)
    over = used - 0.62 * cap
    v = {}
    for c in ["metals", "structural_parts"]:
        x = telem.get("inv_" + c, 0.0)
        if over > 0.5 and x > 0.5:
            q = min(x, over)
            v[c] = q
            over = over - q
    if len(v) > 0:
        cmd["vent"] = v
    return cmd
