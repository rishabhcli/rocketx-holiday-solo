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
    latched = telem.get("sel_latched", False)
    work = fault and T < 352.0 and not latched
    cmd = {"enabled": work, "duty_cycle": 0.2 if work else 0.0,
           "coolant_loop": loop_sel(telem),
           "heater_kw": clamp((248.0 - T) * 4.0, 0.0, 60.0),
           "edac_scrub": latched or telem.get("edac_seu_count", 0) > 0,
           "avionics_power_cycle": latched,
           "evade_conjunction": telem.get("in_conjunction", False),
           "auto_repair": False, "repair_kw": 0.0, "cryocooler_kw": 0.0}
    bk = 0.0
    if fc == "drilling_load" or glaze > 0.5:
        cmd["drill_rpm"] = -110.0
        bk = 35.0
    else:
        cmd["drill_rpm"] = 0.0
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
    return cmd
