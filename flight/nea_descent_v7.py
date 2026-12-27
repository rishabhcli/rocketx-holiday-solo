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
    if mem.get("half", 0) == 1:
        mem["half"] = 0
        mem["wait"] = 4
        cmd["throttle"] = 0.32
        cmd["pitch_deg"] = mem.get("p2", 90.0)
        return cmd
    wait = mem.get("wait", 0)
    if wait > 0:
        mem["wait"] = wait - 1
        return cmd
    lim = 1.12 * telem.get("max_touchdown_speed_ms", 1.2)
    if dv > 0.9:
        goal = 9.0
        if vr > -0.05 and n < 4:
            goal = -0.55
        elif vr < 0.0 - lim and alt < 70.0 and n < 14:
            goal = -0.45
        elif vr < -3.0 and n < 14:
            goal = -0.9
        if goal < 5.0:
            y = goal - vr
            x = 0.0 - vt
            big = sqrt(x * x + y * y)
            phi = degrees(atan2(y, x))
            beta = degrees(acos(clamp(big / (2.0 * dv), 0.0, 1.0)))
            a = phi + beta
            b = phi - beta
            if a > 180.0:
                a = a - 360.0
            if b < -180.0:
                b = b + 360.0
            mem["pulses"] = n + 1
            mem["half"] = 1
            mem["p2"] = b
            cmd["throttle"] = 0.32
            cmd["pitch_deg"] = a
        return cmd
    if vr > -0.05 and n < 4:
        side = clamp(vt / dv, -0.9, 0.9)
        mem["pulses"] = n + 1
        mem["wait"] = 4
        cmd["throttle"] = 0.32
        cmd["pitch_deg"] = -90.0 - degrees(asin(side))
        return cmd
    if vr < 0.0 - lim and alt < 60.0 and vr + dv < 0.15 and n < 6:
        mem["pulses"] = n + 1
        mem["wait"] = 4
        cmd["throttle"] = 0.32
    return cmd
