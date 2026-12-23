def step(telem, mem):
    alt = telem.get("alt_m", 1000.0)
    vr = telem.get("v_radial_ms", 0.0)
    vt = telem.get("v_rel_tangential_ms", 0.0)
    g = telem.get("local_g_ms2", telem.get("body_g_ms2", 0.0))
    m = max(telem.get("mass_t", 20.0), 0.1)
    fmax = telem.get("max_thrust_kn", 12.0)
    amax = fmax / m
    amin = amax * telem.get("min_throttle", 0.32)
    vtd = telem.get("max_touchdown_speed_ms", 1.2)
    vlim = min(0.5 * vtd, 0.6)
    if alt > 400.0:
        vref = -min(4.0, 0.02 * alt)
    elif alt > 40.0:
        vref = -max(vlim, 0.01 * alt)
    else:
        vref = -0.6 * vlim
    av = (vref - vr) / 2.0 + g
    ah = -vt / 2.0
    a = sqrt(av * av + ah * ah)
    cmd = {"anchor_grapple": alt < 40.0, "active_engines": 1}
    if a < 0.5 * amin:
        cmd["throttle"] = 0.0
        cmd["pitch_deg"] = 90.0
        return cmd
    thr = a / amax
    if thr < 0.32:
        thr = 0.32
    if thr > 1.0:
        thr = 1.0
    cmd["throttle"] = thr
    cmd["pitch_deg"] = atan2(av, ah) * 57.29577951308232
    return cmd
