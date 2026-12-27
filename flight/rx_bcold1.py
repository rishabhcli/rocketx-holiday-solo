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
    on = T < 372.0 and not latched
    d = 0.03
    cmd = {"enabled": on, "duty_cycle": d if on else 0.0, "recipe": "fabricate_avionics", "extract_target": "thorium_isotopes"}
    cmd["heater_kw"] = clamp((248.0 - T) * 4.0, 0.0, 60.0)
    cmd["coolant_loop"] = loop_sel(telem)
    cmd["edac_scrub"] = latched or telem.get("edac_seu_count", 0) > 0
    cmd["avionics_power_cycle"] = latched
    cmd["evade_conjunction"] = telem.get("in_conjunction", False)
    cmd["auto_repair"] = False
    cmd["repair_kw"] = 0.0
    cap = telem.get("battery_cap_kwh", 60.0)
    cool = 0.2
    if cap > 700.0 and cap < 1000.0:
        cool = 16.0 * clamp((318.0 - T) / 14.0, 0.0, 1.0)
        if telem.get("last_power_ratio", 1.0) < 0.9:
            cool = min(cool, 0.8 * telem.get("solar_gen_kw", 0.0) + 1.0)
    cmd["cryocooler_kw"] = cool
    bk = 0.0
    if fc == "drilling_load" or glaze > 0.5:
        cmd["drill_rpm"] = -110.0
        bk = 35.0
    elif not on:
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
    return cmd
