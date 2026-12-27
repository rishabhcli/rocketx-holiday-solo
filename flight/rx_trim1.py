def step_site(telem, mem):
    cap = max(telem.get("storage_cap_t", 44.0), 44.0)
    used = telem.get("storage_used_t", 0.0)
    T = telem.get("bus_temp_k", 293.0)
    cmd = {"enabled": True, "duty_cycle": 0.0, "drill_rpm": 0.0}
    cmd["heater_kw"] = clamp((248.0 - T) * 4.0, 0.0, 30.0)
    cmd["coolant_loop"] = "stowed" if T < 290.0 else "dual"
    over = used - 0.985 * cap
    if over <= 0.0:
        return cmd
    v = {}
    m = telem.get("inv_metals", 0.0)
    spare = {}
    spare["regolith"] = telem.get("inv_regolith", 0.0)
    spare["lox"] = telem.get("inv_lox", 0.0) - 7.0 * telem.get("inv_lh2", 0.0) - 1000.0
    spare["thorium_isotopes"] = telem.get("inv_thorium_isotopes", 0.0)
    spare["pgms"] = telem.get("inv_pgms", 0.0) - 0.14 * m - 5000000.0
    for c in ["regolith", "lox", "thorium_isotopes", "pgms"]:
        x = spare[c]
        if x > 0.0 and over > 0.0:
            q = min(x, over)
            v[c] = q
            over = over - q
    if over > 0.0 and over < 0.15 * cap:
        q = min(telem.get("inv_water_ice", 0.0), over)
        if q > 0.0:
            v["water_ice"] = q
    if len(v) > 0:
        cmd["vent"] = v
    return cmd
