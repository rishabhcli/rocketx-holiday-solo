def step(telem, mem):
    alt = telem.get("alt_m", 1.0e5)
    vr = telem.get("v_radial_ms", 0.0)
    vt = telem.get("v_tangential_ms", 0.0)
    va = telem.get("v_air_ms", 0.0)
    r = telem.get("r_m", 6.4e6)
    g = telem.get("local_g_ms2", 9.8)
    q = telem.get("dyn_pressure_pa", 0.0)
    m = max(1.0, telem.get("mass_t", 100.0)) * 1000.0
    fuel = telem.get("stage_fuel_t", 0.0)
    fmax = telem.get("max_thrust_kn", 0.0) * 1000.0
    n = telem.get("engine_count", 1)
    aoa = 30.0
    dacc = q * 597.2 / m
    if va > 1500.0:
        grav = g - vt * vt / r
        goal = 49.0
        if va > 9000.0:
            goal = 58.8
        err = (goal - dacc) / goal
        vref = -clamp(250.0 * err, -120.0, 260.0)
        if va < 7000.0:
            vref = vref - 40.0
        need = 0.12 * (vref - vr) + grav
        u = clamp(need / max(0.05, dacc * 0.5), -1.0, 1.0)
        aoa = 30.0 * u
        if dacc < 2.0 and vr < -100.0 and va > 9000.0:
            aoa = 30.0
        return {"aoa_cmd_deg": aoa, "bank_deg": 0.0, "throttle": 0.0}
    if va > 330.0 or alt > 6000.0 or fuel <= 0.005 or fmax <= 0.0:
        return {"aoa_cmd_deg": aoa, "bank_deg": 0.0, "throttle": 0.0}
    sink = max(0.0, 0.0 - vr)
    drag = q * 486.1 / m
    amax = fmax * 0.93 / m
    net = amax - g
    if net < 0.3:
        return {"aoa_cmd_deg": aoa, "bank_deg": 0.0, "throttle": 1.0}
    use = 0.80 * net
    stop = max(0.0, sink * sink - 9.0) / (2.0 * use) + 5.0 + 0.55 * sink
    if mem.get("burn", 0) == 0 and stop < alt:
        return {"aoa_cmd_deg": aoa, "bank_deg": 0.0, "throttle": 0.0}
    mem["burn"] = 1
    h = max(0.0, alt - 4.0)
    vtgt = sqrt(9.0 + 2.0 * use * h)
    a = g + use + 1.6 * (sink - vtgt) - drag
    if h < 1.0:
        a = g + 1.5 * (sink - 3.0) - drag
    if sink < 2.0:
        a = 0.0
    want = a * m / fmax
    ae = n
    thr = 0.0
    if want > 0.02:
        k = 1
        while k < n and want * n / k > 0.97:
            k = k + 1
        ae = k
        thr = clamp(want * n / k, 0.32, 1.0)
    return {"aoa_cmd_deg": aoa, "bank_deg": 0.0, "throttle": thr, "active_engines": ae}
