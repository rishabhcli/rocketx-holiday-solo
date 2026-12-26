def step(telem, mem):
    alt = telem.get("alt_m", 1000.0)
    vr = telem.get("v_radial_ms", 0.0)
    vt = telem.get("v_tangential_ms", 0.0)
    m = max(telem.get("mass_t", 20.0), 0.1)
    fmax = telem.get("max_thrust_kn", 0.0)
    cmd = {"anchor_grapple": alt < 40.0, "active_engines": 1, "throttle": 0.0, "pitch_deg": 90.0}
    if fmax < 0.001 or alt <= 0.3:
        return cmd
    dv = 0.32 * fmax / m * 0.5
    n = mem.get("pulses", 0)
    wait = mem.get("wait", 0)
    if wait > 0:
        mem["wait"] = wait - 1
        return cmd
    if vr > -0.05 and n < 4:
        side = clamp(vt / dv, -0.9, 0.9)
        mem["pulses"] = n + 1
        mem["wait"] = 4
        cmd["throttle"] = 0.32
        cmd["pitch_deg"] = -90.0 - degrees(asin(side))
        return cmd
    lim = 1.12 * telem.get("max_touchdown_speed_ms", 1.2)
    if vr < 0.0 - lim and alt < 60.0 and vr + dv < 0.15 and n < 6:
        mem["pulses"] = n + 1
        mem["wait"] = 4
        cmd["throttle"] = 0.32
    return cmd
