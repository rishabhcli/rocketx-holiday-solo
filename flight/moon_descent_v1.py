def step(telem, mem):
    alt = telem.get("alt_m", 1000.0)
    vr = telem.get("v_radial_ms", 0.0)
    vti = telem.get("v_tangential_ms", 0.0)
    vt = telem.get("v_rel_tangential_ms", vti)
    r = max(telem.get("r_m", 1000.0), 1.0)
    g = telem.get("local_g_ms2", 0.0)
    m = max(telem.get("mass_t", 20.0), 0.1)
    fmax = telem.get("max_thrust_kn", 0.0)
    vtd = telem.get("max_touchdown_speed_ms", 1.2)
    cmd = {"anchor_grapple": alt < 40.0, "active_engines": 1, "throttle": 0.0, "pitch_deg": 90.0}
    if fmax < 0.001 or alt <= 0.3:
        return cmd
    amax = fmax / m
    h0 = mem.get("h0", 0.0)
    if h0 <= 0.0:
        h0 = max(alt, 1.0)
        mem["h0"] = h0
    pulse = 0.16 * amax
    cap = clamp(h0 / 800.0, 0.3 * vtd, 150.0)
    brk = max(0.22 * amax - g, 0.01)
    low = 0.35 * vtd
    vd = min(cap, sqrt(2.0 * brk * max(alt - 12.0, 0.0)) + low)
    er = 0.0 - vd - vr
    et = 0.0 - vt
    if alt < 60.0 and er < 0.0:
        er = 0.0
    dvn = hypot(er, et)
    if dvn < 0.62 * pulse + 0.05:
        return cmd
    cmd["throttle"] = clamp(dvn / 0.5 / amax, 0.32, 1.0)
    cmd["pitch_deg"] = degrees(atan2(er, et))
    return cmd
