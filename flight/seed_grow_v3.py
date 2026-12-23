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
    bat = telem.get("battery_pct", 1.0)
    h = telem.get("health", 1.0)
    parts = telem.get("inv_structural_parts", 0.0)
    need = telem.get("repair_parts_needed_t", 0.0)
    latched = telem.get("sel_latched", False)
    peak = max(T, mem.get("peak", T) - 2.0)
    mem["peak"] = peak
    d = mem.get("d", 0.6)
    d = d + 0.015 * (360.0 - T)
    if T > 350.0 and d > 1.0:
        d = 1.0
    if d > 1.25:
        d = 1.25
    if d < 0.15:
        d = 0.15
    mem["d"] = d
    duty = d
    if bat < 0.25:
        duty = min(duty, 0.5)
    if bat < 0.10:
        duty = min(duty, 0.15)
    if T > 372.0:
        duty = min(duty, 0.25)
    if T > 378.0:
        duty = min(duty, 0.08)
    if T > 384.0:
        duty = 0.0
    if fault and duty < 0.2 and T < 352.0:
        duty = 0.2
    cmd = {"enabled": not latched or fault, "coolant_loop": loop_sel(telem), "duty_cycle": duty,
           "heater_kw": clamp((248.0 - T) * 4.0, 0.0, 60.0),
           "edac_scrub": latched or telem.get("edac_seu_count", 0) > 0,
           "avionics_power_cycle": latched,
           "evade_conjunction": telem.get("in_conjunction", False)}
    bk = 0.0
    if fc == "drilling_load" or glaze > 0.5:
        cmd["drill_rpm"] = -110.0
        bk = 35.0
    elif bit > 650.0:
        cmd["drill_rpm"] = 40.0
    elif bit > 560.0:
        cmd["drill_rpm"] = 60.0
    elif bit > 520.0:
        cmd["drill_rpm"] = 80.0
    else:
        cmd["drill_rpm"] = 120.0
    if fc == "electrochemical_stack" or foul > 0.3:
        cmd["purge_valve_open"] = True
        bk = 50.0
    else:
        cmd["purge_valve_open"] = False
    if T > 345.0:
        bk = min(bk, 15.0)
    cmd["bakeout_kw"] = bk
    if fc == "solar_array" or dust > 0.1:
        cmd["eds_dust_sweep_kw"] = 25.0
        cmd["gimbal_dither"] = True
    else:
        cmd["eds_dust_sweep_kw"] = 0.0
        cmd["gimbal_dither"] = False
    rep = (h < 0.93 or fault) and parts >= max(need, 0.2)
    cmd["auto_repair"] = rep
    cmd["repair_kw"] = 25.0 if rep else 0.0
    if telem.get("lh2_ullage_kpa", 0.0) > 260.0:
        cmd["cryocooler_kw"] = 20.0
    else:
        cmd["cryocooler_kw"] = 0.0
    return cmd
