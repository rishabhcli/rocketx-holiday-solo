def loop_sel(telem):
    la = telem.get("loop_a_kpa", 200.0)
    lb = telem.get("loop_b_kpa", 200.0)
    if la < 160.0 and lb >= 160.0:
        return "loop_b"
    if lb < 160.0 and la >= 160.0:
        return "loop_a"
    return "dual"
def step_site(telem, mem):
    T = telem.get("bus_temp_k", 293.0)
    glaze = telem.get("auger_glaze_mm", 0.0)
    bit = telem.get("drill_bit_temp_k", 300.0)
    bat = telem.get("battery_pct", 1.0)
    h = telem.get("health", 1.0)
    parts = telem.get("inv_structural_parts", 0.0)
    need = telem.get("repair_parts_needed_t", 0.0)
    latched = telem.get("sel_latched", False)
    peak = max(T, mem.get("peak", T) - 2.0)
    mem["peak"] = peak
    duty = 1.0
    if bat < 0.25:
        duty = 0.5
    if bat < 0.10:
        duty = 0.15
    if peak > 335.0:
        duty = min(duty, 0.8)
    if peak > 350.0:
        duty = min(duty, 0.55)
    if peak > 362.0:
        duty = min(duty, 0.3)
    if peak > 375.0:
        duty = min(duty, 0.1)
    if peak > 385.0:
        duty = 0.0
    bake = mem.get("bake", 0)
    fc = telem.get("anomaly_code", "")
    if (glaze > 1.2 or fc == "drilling_load") and bake == 0:
        bake = 1
    duty = 0.0
    cmd = {"enabled": False, "coolant_loop": loop_sel(telem), "duty_cycle": duty,
           "heater_kw": clamp((248.0 - T) * 4.0, 0.0, 60.0),
           "edac_scrub": latched or telem.get("edac_seu_count", 0) > 0,
           "avionics_power_cycle": latched,
           "evade_conjunction": telem.get("in_conjunction", False),
           "eds_dust_sweep_kw": 12.0 if telem.get("solar_dust_coat", 0.0) > 0.15 else 0.0,
           "purge_valve_open": telem.get("stack_fouling", 0.0) > 0.4}
    if bake > 0:
        cmd["drill_rpm"] = -60.0
        cmd["bakeout_kw"] = 45.0
        bake = bake - 1
    else:
        cmd["bakeout_kw"] = 0.0
        if bit > 650.0:
            cmd["drill_rpm"] = 40.0
        elif bit > 560.0:
            cmd["drill_rpm"] = 60.0
        elif bit > 520.0:
            cmd["drill_rpm"] = 80.0
        else:
            cmd["drill_rpm"] = 120.0
    mem["bake"] = bake
    rep = (h < 0.92 or telem.get("has_active_fault", False)) and parts >= max(need, 0.2)
    cmd["auto_repair"] = rep
    cmd["repair_kw"] = 25.0 if rep else 0.0
    if telem.get("lh2_ullage_kpa", 0.0) > 260.0:
        cmd["cryocooler_kw"] = 20.0
    else:
        cmd["cryocooler_kw"] = 0.0
    return cmd
