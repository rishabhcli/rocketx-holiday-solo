"""Embedded controller checks with a minimal simulator math shim."""
import math
import pathlib
import unittest

FLIGHT = pathlib.Path(__file__).resolve().parents[1] / 'flight'


def program(name, entry='step_site'):
    source = FLIGHT / (name + '.py')
    scope = dict(vars(math), clamp=lambda x, lo, hi: min(max(x, lo), hi))
    exec(compile(source.read_text(), str(source), 'exec'), scope)
    return scope[entry]


class Controllers(unittest.TestCase):
    def test_all_flight_sources_parse(self):
        for source in FLIGHT.glob('*.py'):
            with self.subTest(source=source.name):
                compile(source.read_text(), str(source), 'exec')

    def test_descent_grapple_and_no_thrust(self):
        step = program('nea_descent_v6', 'step')
        result = step({'alt_m': 24, 'max_thrust_kn': 0}, {})
        self.assertTrue(result['anchor_grapple'])
        self.assertEqual(result['throttle'], 0)

    def test_new_thermal_controller_holds_off_until_cool(self):
        step = program('rx_zg1')
        mem = {}
        self.assertFalse(step({'bus_temp_k': 355}, mem)['enabled'])
        self.assertFalse(step({'bus_temp_k': 340}, mem)['enabled'])
        self.assertTrue(step({'bus_temp_k': 325}, mem)['enabled'])

    def test_purge_keeps_reserves_and_limits_the_vent(self):
        step = program('rx_purge3')
        result = step({'storage_cap_t': 100, 'storage_used_t': 88,
                       'inv_silicon': 17, 'inv_regolith': 50}, {})
        self.assertEqual(result['vent'], {'silicon': 2, 'regolith': 6})
        self.assertNotIn('vent', step({'storage_used_t': 5}, {}))

    def test_fuel_controller_stops_drilling_when_ice_is_stocked(self):
        step = program('rx_xfuel')
        result = step({'inv_water_ice': 60, 'storage_cap_t': 100}, {})
        self.assertEqual(result['recipe'], 'electrolyze_ice')
        self.assertEqual(result['drill_rpm'], 0)

    def test_reentry_waits_then_burns(self):
        step = program('ret_entry_v4', 'step')
        fast = step({'alt_m': 7e4, 'v_air_ms': 9500, 'v_radial_ms': -300,
                     'v_tangential_ms': 9400, 'mass_t': 300}, {})
        self.assertEqual(fast['throttle'], 0.0)
        low = {'alt_m': 5000, 'v_air_ms': 300, 'v_surface_ms': 300, 'v_radial_ms': -280,
               'mass_t': 300, 'stage_fuel_t': 30, 'max_thrust_kn': 8000,
               'engine_count': 6, 'dyn_pressure_pa': 30000}
        mem = {}
        self.assertEqual(step(low, mem)['throttle'], 0.0)
        burn = step(dict(low, alt_m=300), mem)
        self.assertEqual(mem['burn'], 1)
        self.assertGreaterEqual(burn['throttle'], 0.32)
        self.assertLessEqual(burn['throttle'], 1.0)
        self.assertEqual(step(dict(low, stage_fuel_t=0), {})['throttle'], 0.0)

    def test_moon_programs_stop_cleanly(self):
        for name in ('luna_descent_v1', 'moon_descent_v1'):
            step = program(name, 'step')
            down = step({'alt_m': 0.2, 'max_thrust_kn': 500}, {})
            self.assertTrue(down['anchor_grapple'], name)
            self.assertEqual(down['throttle'], 0.0, name)
        ascent = program('luna_ascent_v1', 'step')
        sample = {'alt_m': 10, 'max_thrust_kn': 2000, 'mass_t': 200, 'engine_count': 4}
        self.assertGreaterEqual(ascent(sample, {})['throttle'], 0.32)
        self.assertEqual(ascent(sample, {'done': 1})['throttle'], 0.0)

    def test_cold_block_with_an_empty_battery_stays_off(self):
        step = program('rx_dark1')
        sick = {'has_active_fault': True, 'anomaly_code': 'solar_array',
                'bus_temp_k': 260, 'battery_pct': 60}
        self.assertTrue(step(sick, {})['enabled'])
        self.assertFalse(step(dict(sick, battery_pct=5), {})['enabled'])
        self.assertFalse(step(dict(sick, anomaly_code='thermal_bus'), {})['enabled'])
        self.assertFalse(step(dict(sick, bus_temp_k=230), {})['enabled'])

    def test_vents_never_take_more_than_the_overflow(self):
        for name in ('rx_trim1', 'rx_purge5'):
            step = program(name)
            self.assertNotIn('vent', step({'storage_cap_t': 1e6, 'storage_used_t': 5e5}, {}))
            full = {'storage_cap_t': 1e6, 'storage_used_t': 1e6,
                    'inv_regolith': 6e5, 'inv_lox': 1e5, 'inv_metals': 3e5}
            vent = step(full, {})['vent']
            self.assertLessEqual(sum(vent.values()), 1e6 - 0.93e6 + 1, name)
            self.assertNotIn('structural_parts', vent)

    def test_low_power_program_asks_for_less_heat(self):
        sample = {'bus_temp_k': 245, 'battery_pct': 40}
        heat = [program(name)(sample, {})['heater_kw']
                for name in ('rx_park2', 'rx_dark2', 'rx_dark4')]
        self.assertEqual(heat, sorted(heat, reverse=True))
        self.assertGreater(heat[1], heat[2])
        self.assertEqual(program('rx_dark4')(sample, {})['coolant_loop'], 'stowed')
        self.assertEqual(program('rx_dark2')(sample, {})['coolant_loop'], 'dual')

    def test_ice_sites_keep_the_oxygen_their_hydrogen_needs(self):
        stock = {'storage_cap_t': 1e6, 'storage_used_t': 5e5, 'inv_lox': 3e5}
        for old, new in (('rx9_free2', 'rx9_free4'), ('rx_ice2', 'rx_ice3')):
            self.assertIn('lox', program(old)(dict(stock, inv_lh2=5e4), {}).get('vent', {}), old)
            self.assertNotIn('lox', program(new)(dict(stock, inv_lh2=5e4), {}).get('vent', {}), new)

    def test_reentry_v5_holds_fire_high_up_and_with_empty_tanks(self):
        step = program('ret_entry_v5', 'step')
        self.assertEqual(step({'alt_m': 7e4, 'v_air_ms': 9500, 'v_radial_ms': -300,
                               'v_tangential_ms': 9400, 'mass_t': 300}, {})['throttle'], 0.0)
        self.assertEqual(step({'alt_m': 900, 'v_air_ms': 200, 'v_radial_ms': -190,
                               'mass_t': 300, 'stage_fuel_t': 0,
                               'max_thrust_kn': 8000, 'engine_count': 6}, {})['throttle'], 0.0)

    def test_warm_freighter_keeps_its_cooler_on_when_pressure_climbs(self):
        warm = {'in_transit': True, 'solar_gen_kw': 20, 'bus_temp_k': 324,
                'lh2_ullage_kpa': 120}
        old, new = program('rx_ret11'), program('rx_ret12')
        self.assertLess(old(warm, {})['cryocooler_kw'], 7)
        self.assertGreater(new(warm, {})['cryocooler_kw'], 7)
        # nothing changes while the pressure is low, and a really hot bus still comes first
        calm = dict(warm, lh2_ullage_kpa=110)
        self.assertEqual(old(calm, {}), new(calm, {}))
        self.assertEqual(new(dict(warm, bus_temp_k=353), {})['cryocooler_kw'], 0)
