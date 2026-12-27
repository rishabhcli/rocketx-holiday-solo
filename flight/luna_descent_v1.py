def step(telem, mem):
    alt = telem.get("alt_m", 1000.0)
    vr = telem.get("v_radial_ms", 0.0)
    vti = telem.get("v_tangential_ms", 0.0)
    vt = telem.get("v_rel_tangential_ms", vti)
    r = max(telem.get("r_m", 1737400.0), 1.0)
    g0 = telem.get("local_g_ms2", 1.62)
    m = max(telem.get("mass_t", 20.0), 0.1)
    fmax = telem.get("max_thrust_kn", 0.0)
    ne = int(max(1, telem.get("engine_count", 1)))
    cmd = {"anchor_grapple": alt < 40.0, "active_engines": 1, "throttle": 0.0, "pitch_deg": 90.0}
    if fmax < 0.001 or alt <= 0.3:
        return cmd
    if alt < 800.0:
        cmd["divert_cmd_ms"] = 6.0
    amax = fmax / m
    g = max(g0 - vti * vti / r, 0.0)
    aup = max(0.58 * amax - g0, 0.2 * amax)
    vd = min(sqrt(2.0 * aup * max(alt - 25.0, 0.0)) + 2.0, 1200.0)
    er = 0.0 - vd - vr
    nr = 0.0
    if er > 0.0 - 0.03 * vd - 0.6:
        ff = aup if alt > 25.0 else 0.0
        nr = g + ff + er / 1.2
    nr = clamp(nr, 0.0, 0.97 * amax)
    lim = sqrt(max(amax * amax - nr * nr, 0.0))
    nt = clamp((0.0 - vt) / 1.4, 0.0 - lim, lim)
    if abs(vt) < 0.6:
        nt = 0.0
    a = hypot(nr, nt)
    one = amax / ne
    if a < 0.18 * one:
        return cmd
    n = 1
    while n < ne and n * one < a:
        n = n + 1
    cmd["active_engines"] = n
    cmd["throttle"] = clamp(a / (n * one), 0.32, 1.0)
    cmd["pitch_deg"] = degrees(atan2(nr, nt))
    return cmd
