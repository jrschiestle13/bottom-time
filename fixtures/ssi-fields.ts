/** Every field that SSI gives a dive, in its order. A ~ stands for `odin_user_log_`. Most are for freediving and
 *  rebreathers, and always empty. */
export const DIVE_FIELDS = `
~id ~user_master_id ~nr ~dive_type ~dive_sites_id ~date ~entry_time ~divetime ~buddy_ids
~leader_nr ~comment ~units ~rating ~deleted ~var_divetype_id ~var_water_body_id
~var_watertype_id ~var_entry_id ~var_current_id ~var_surface_id ~var_weather_id ~var_tanktype_id
~depth_m ~depth_ft ~watertemp_c ~watertemp_f ~airtemp_c ~airtemp_f ~vis_m ~vis_ft ~weight_kg
~weight_lb ~tank_vol_l ~tank_vol_cuft ~ean ~ean_percent ~var_specialdive_id ~pressure_start_bar
~pressure_end_bar ~pressure_start_psi ~pressure_end_psi ~avg_depth_m ~avg_depth_ft ~amv_l
~amv_psi ~gear_details ~animal_ids ~verified ~confirmed ~divecenter_confirmed
~divecenter_confirmed_id ~divecenter_confirmed_name ~leader_confirmed_id ~leader_confirmed_name
~user_confirmed_id ~user_confirmed_name ~buddy_confirmed_buddyid ~buddy_confirmed_name
~transferDate ~diveComputer ~diveComputerData ~depthDataset ~last_sync ~si_before
~watertemp_max_c ~watertemp_max_f ~gf_set ~gf_set_1 ~gf_set_2 ~gf_end ~cns_start ~cns_end
~otu_start ~otu_end ~tempDataset ~gfnowDataset ~gfSurfDataset ~deepestDecoDataset
~tankPressureDataset ~alarmDataset ~freeDiveSessionCharts ~divecomputer_dive_ref
~divecomputer_ref ~alarm_fast_ascent ~alarm_deco_stop ~alarm_deco_violation
~divecomputer_imported updates app_version timestamp ~data_frd_id ~data_frd_log_id
x_odin_user_log_frd_suit ~frd_weight_kg ~frd_weight_lb ~frd_neutral_m ~frd_neutral_ft
~frd_divetype_id x_odin_user_log_frdwater_body_id ~frddisc_STA ~frddisc_STA_WU ~frddisc_STA_MAX
~frddisc_STA_CT ~frddisc_STATT ~frddisc_STATT_RP ~frddisc_STATT_MAX ~frddisc_WAPN
~frddisc_WAPN_WU ~frddisc_WAPN_RP ~frddisc_WAPN_MAX ~frddisc_DNF ~frddisc_DNF_WU
~frddisc_DNF_MAX_m ~frddisc_DNF_MAX_ft ~frddisc_DYN ~frddisc_DYN_WU ~frddisc_DYN_MAX_m
~frddisc_DYN_MAX_ft ~frddisc_DYNTT ~frddisc_DYNTT_RP ~frddisc_DYNTT_MAX_m ~frddisc_DYNTT_MAX_ft
~frddisc_FIM ~frddisc_FIM_WU ~frddisc_FIM_MAX_m ~frddisc_FIM_MAX_ft ~frddisc_FIM_TIME
~frddisc_CWT ~frddisc_CWT_WU ~frddisc_CWT_MAX_m ~frddisc_CWT_MAX_ft ~frddisc_CWT_TIME
~frddisc_CNF ~frddisc_CNF_WU ~frddisc_CNF_MAX_m ~frddisc_CNF_MAX_ft ~frddisc_CNF_TIME
~frddisc_VWT ~frddisc_VWT_WU ~frddisc_VWT_MAX_m ~frddisc_VWT_MAX_ft ~frddisc_VWT_TIME
~frddisc_FRC ~frddisc_FRC_RP ~frddisc_FRC_MAX_m ~frddisc_FRC_MAX_ft ~data_xr_dive_id
~data_xr_log_id ~xr_divetype_id ~xr_total_deco_time ~xr_planned_bottom_time
~xr_planned_deco_time ~xr_planned_depth ~xr_back ~xr_back_tanktype_id ~xr_back_vol_l
~xr_back_vol_cuft ~xr_back_o2 ~xr_back_he ~xr_back_start_bar ~xr_back_end_bar ~xr_back_start_psi
~xr_back_end_psi ~xr_deco1 ~xr_deco1_tanktype_id ~xr_deco1_vol_l ~xr_deco1_vol_cuft ~xr_deco1_o2
~xr_deco1_he ~xr_deco1_start_bar ~xr_deco1_end_bar ~xr_deco1_start_psi ~xr_deco1_end_psi
~xr_deco2 ~xr_deco2_tanktype_id ~xr_deco2_vol_l ~xr_deco2_vol_cuft ~xr_deco2_o2 ~xr_deco2_he
~xr_deco2_start_bar ~xr_deco2_end_bar ~xr_deco2_start_psi ~xr_deco2_end_psi ~xr_deco3
~xr_deco3_tanktype_id ~xr_deco3_vol_l ~xr_deco3_vol_cuft ~xr_deco3_o2 ~xr_deco3_he
~xr_deco3_start_bar ~xr_deco3_end_bar ~xr_deco3_start_psi ~xr_deco3_end_psi ~xr_sac_bottom_l
~xr_sac_bottom_psi ~xr_sac_deco_l ~xr_sac_deco_psi ~data_scr_dive_id ~data_scr_log_id
~scr_unit_id ~scr_total_deco_time ~scr_sac_bailout_l ~scr_sac_bailout_psi ~scr_sac_deco_l
~scr_sac_deco_psi ~scr_bottom_tanktype_id ~scr_bottom_tank_vol_l ~scr_bottom_tank_vol_cuft
~scr_bottom_o2 ~scr_bottom_setpoint ~scr_bottom_start_bar ~scr_bottom_start_psi
~scr_bottom_end_bar ~scr_bottom_end_psi ~scr_deco ~scr_deco_tanktype_id ~scr_deco_tank_vol_l
~scr_deco_tank_vol_cuft ~scr_deco_o2 ~scr_deco_setpoint ~scr_deco_start_bar ~scr_deco_start_psi
~scr_deco_end_bar ~scr_deco_end_psi ~scr_start_time ~scr_end_time ~scr_oc ~data_ccr_dive_id
~data_ccr_log_id ~ccr_unit_id ~ccr_total_deco_time ~ccr_sac_bailout_l ~ccr_sac_bailout_psi
~ccr_sac_deco_l ~ccr_sac_deco_psi ~ccr_bottom_tanktype_id ~ccr_bottom_tank_vol_l
~ccr_bottom_tank_vol_cuft ~ccr_o2 ~ccr_o2_tanktype_id ~ccr_o2_tank_vol_l ~ccr_o2_tank_vol_cuft
~ccr_o2_start_bar ~ccr_o2_start_psi ~ccr_o2_end_bar ~ccr_o2_end_psi ~ccr_diluent_gas
~ccr_diluent_tanktype_id ~ccr_diluent_tank_vol_l ~ccr_diluent_tank_vol_cuft ~ccr_diluent_o2
~ccr_diluent_he ~ccr_diluent_start_bar ~ccr_diluent_start_psi ~ccr_diluent_end_bar
~ccr_diluent_end_psi ~ccr_bailout01 ~ccr_bailout01_tanktype_id ~ccr_bailout01_tank_vol_l
~ccr_bailout01_tank_vol_cuft ~ccr_bailout01_o2 ~ccr_bailout01_he ~ccr_bailout01_start_bar
~ccr_bailout01_start_psi ~ccr_bailout01_end_bar ~ccr_bailout01_end_psi ~ccr_bailout02
~ccr_bailout02_tanktype_id ~ccr_bailout02_tank_vol_l ~ccr_bailout02_tank_vol_cuft
~ccr_bailout02_o2 ~ccr_bailout02_he ~ccr_bailout02_start_bar ~ccr_bailout02_start_psi
~ccr_bailout02_end_bar ~ccr_bailout02_end_psi ~ccr_bailout03 ~ccr_bailout03_tanktype_id
~ccr_bailout03_tank_vol_l ~ccr_bailout03_tank_vol_cuft ~ccr_bailout03_o2 ~ccr_bailout03_he
~ccr_bailout03_start_bar ~ccr_bailout03_start_psi ~ccr_bailout03_end_bar ~ccr_bailout03_end_psi
~data_deco_dive_id ~data_deco_log_id ~deco_dive ~deco_time ~deco_gas ~deco_gas_tanktype_id
~deco_gas_tank_vol_l ~deco_gas_tank_vol_cuft ~deco_gas_o2 ~deco_gas_start_bar ~deco_gas_end_bar
~deco_gas_start_psi ~deco_gas_end_psi ~snorkel_user_log_id ~snorkel_distance_m
~snorkel_distance_ft ~snorkel_number_of_sub_dives ~snorkel_sub_dive_id_max_depth
~snorkel_sub_dive_id_max_divetime ~snorkel_max_sub_divetime_seconds log_linked_log_id
log_linked_mid log_linked_leader_nr log_linked_facility_id log_linked_brevet_rule_id
log_linked_update_comment log_linked_updated_by log_linked_timestamp log_extended_data_log_id
log_extended_data_mid log_extended_data_cleanup_weight_kg log_extended_data_cleanup_weight_lb
log_extended_data_latitude log_extended_data_longitude log_extended_data_divesite_name
log_extended_data_divesite_spot log_extended_data_decomodel log_extended_data_conservatism
log_extended_data_mblevel log_extended_data_hashedidentifier
log_extended_data_libdivecomputer_identifier_base64 log_extended_data_diverlogplus_dive_mode
log_dataset_log_id log_dataset_mid log_updated ~apple_watch_log_id ~apple_watch_mid
~apple_watch_id ~apple_watch ~pressureDataset ~heartRateDataset ~batteryLevelDataset
~accelerationDataset ~gyroDataset ~heartRateMin ~heartRateMax ~heartRateAvg ~batteryLevelStart
~batteryLevelEnd ~pos_start_latitude ~pos_start_longitude ~pos_end_latitude ~pos_end_longitude
~housing ~housing_dive_local_id ~housing_local_dive_media ~dive_on_own_risk
~dive_on_own_risk_os_app ~apple_watch_os_version ~apple_watch_app_version ~apple_watch_updated
log_media_log_id log_media_mid log_media_updated log_aad_log_id log_aad_mid log_aad_aa_id
log_aad_identifier log_aad_aer_id log_aad_deleted log_aad_updates log_aad_updated_by
log_aad_updated ~gearconfiguration_log_id ~gearconfiguration_mid ~gearconfiguration_id
~gearconfiguration_timestamp user_log_id log_divecomputer_archive_id log_user_divecomputer_id
log_user_divecomputer_raw_data_header log_user_divecomputer_raw_data_details
log_divecomputer_bottomtimer log_divecomputer_max_sensor_depth log_divecomputer_deleted
log_divecomputer_updated ~datetime ~gear debug_get_dives_for_master_id_for_app_2022
~divecomputer_id ~divecomputer_serial_nr ~divecomputer_firmware ~divecomputer_ble_id
~divecomputer_name ~divecomputer_manufacturer
`
  .trim()
  .split(/\s+/)
  .map((name) => name.replace("~", "odin_user_log_"));
