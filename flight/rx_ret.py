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
    cmd = {"enabled": False, "duty_cycle": 0.0}
    cool = 0.0
    if T < 325.0:
        cool = 0.80 * gen
    heat = 0.0
    if T < 262.0:
        heat = clamp((262.0 - T) * 0.6, 0.0, 0.30 * gen)
        cool = max(0.0, 0.92 * gen - heat)
    cmd["cryocooler_kw"] = clamp(cool, 0.0, 118.0)
    cmd["heater_kw"] = heat
    if T < 278.0:
        cmd["coolant_loop"] = "stowed"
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
    return cmd
