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
    # a cold fault or an empty battery never switches the block on: running it then only wears it out
    bp = telem.get("battery_pct", 100.0)
    on = fault and (fc != "thermal_bus" or T > 330.0) and T > 239.0 and T < 340.0 and not latched and bp > 12.0
    cmd = {"enabled": on, "duty_cycle": 0.03 if on else 0.0}
    # one kilowatt warms the bus one degree a tick and about seven degrees leak away: a gain of one settles at once, a gain of four swings between 241 and 261
    # short of power: hold the bus just above the fault line at 242 K, that takes a tenth less heat
    cmd["heater_kw"] = clamp(251.0 - T, 0.0, 60.0)
    cold = fc == "thermal_bus" and T < 270.0
    cmd["coolant_loop"] = "stowed" if cold else loop_sel(telem)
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
