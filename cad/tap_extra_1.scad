// tap_extra_1 ДОП: 57 pockets
$fn = 28;
panel_w = 203.4;
panel_l = 205.7;
panel_h = 11.55;
hinge_r = 4.0;
hinge_d = 3.3;
knuckle = 7.5;

module pocket(x, cy, tool, length) {
  // Channel is wider than the tool. The top lips are narrower, so the tool snaps in.
  bite = min(0.55, max(0.24, tool * 0.07));
  ch = tool + 0.70;
  opening = max(0.85, tool - bite);
  cz = panel_h - ch/2 - 0.45;
  translate([x, cy, cz]) rotate([0, 90, 0]) cylinder(h=length, d=ch);
  translate([x, cy - opening/2, cz]) cube([length, opening, panel_h - cz + 0.15]);
}

module mark(txt, x, cy) {
  translate([x, cy, panel_h - 0.6])
    linear_extrude(0.75) text(txt, size=3.2, font="Noto Sans", halign="left", valign="center");
}

module knuckles(side) {
  x = side == "left" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;
  n = max(1, floor((panel_l - 10) / (knuckle * 2)));
  start = (panel_l - (n * 2 - 1) * knuckle) / 2;
  shift = side == "right" ? knuckle : 0;
  for (i = [0 : n - 1]) {
    yy = start + shift + i * knuckle * 2;
    translate([x, yy + knuckle/2, panel_h]) rotate([90, 0, 0])
      cylinder(h=knuckle, r=hinge_r, center=true);
  }
}

module pin_hole(side) {
  x = side == "left" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;
  translate([x, -1, panel_h]) rotate([-90, 0, 0]) cylinder(h=panel_l + 2, d=hinge_d);
}

difference() {
  union() {
    cube([panel_w, panel_l, panel_h]);
    knuckles("left");
    knuckles("right");
  }
  pin_hole("left");
  pin_hole("right");
  mark("ДОП", 1.2, panel_l - 3.2);
  mark("M1", 4.500, 6.000);
  pocket(16.500, 6.000, 2.50, 44.00);
  pocket(16.500, 10.700, 2.50, 44.00);
  mark("M1.1", 4.500, 15.400);
  pocket(16.500, 15.400, 2.50, 44.00);
  pocket(16.500, 20.100, 2.50, 44.00);
  mark("M1.2", 4.500, 24.800);
  pocket(16.500, 24.800, 2.50, 44.00);
  pocket(16.500, 29.500, 2.50, 44.00);
  mark("M1.4", 4.500, 34.200);
  pocket(16.500, 34.200, 2.50, 44.00);
  pocket(16.500, 38.900, 2.50, 44.00);
  mark("M1.6", 4.500, 43.600);
  pocket(16.500, 43.600, 2.50, 44.00);
  pocket(16.500, 48.300, 2.50, 44.00);
  mark("M1.7", 4.500, 53.000);
  pocket(16.500, 53.000, 2.50, 44.00);
  pocket(16.500, 57.700, 2.50, 44.00);
  mark("M1.8", 4.500, 62.400);
  pocket(16.500, 62.400, 2.50, 44.00);
  pocket(16.500, 67.100, 2.50, 44.00);
  mark("M2", 4.500, 71.950);
  pocket(16.500, 71.950, 2.80, 49.00);
  pocket(16.500, 76.950, 2.80, 49.00);
  mark("M2.2", 4.500, 81.950);
  pocket(16.500, 81.950, 2.80, 49.00);
  pocket(16.500, 86.950, 2.80, 49.00);
  mark("M2.3", 4.500, 91.950);
  pocket(16.500, 91.950, 2.80, 49.00);
  pocket(16.500, 96.950, 2.80, 49.00);
  mark("M2.5", 4.500, 101.950);
  pocket(16.500, 101.950, 2.80, 54.00);
  pocket(16.500, 106.950, 2.80, 54.00);
  mark("M2.6", 4.500, 111.950);
  pocket(16.500, 111.950, 2.80, 54.00);
  pocket(16.500, 116.950, 2.80, 54.00);
  mark("M3", 4.500, 122.300);
  pocket(16.500, 122.300, 3.50, 60.00);
  pocket(16.500, 128.000, 3.50, 60.00);
  pocket(16.500, 133.700, 3.50, 60.00);
  mark("M3.5", 4.500, 139.650);
  pocket(16.500, 139.650, 4.00, 60.00);
  pocket(16.500, 145.850, 4.00, 60.00);
  mark("M4", 4.500, 152.300);
  pocket(16.500, 152.300, 4.50, 67.00);
  pocket(16.500, 159.000, 4.50, 67.00);
  mark("M4.5", 4.500, 166.450);
  pocket(16.500, 166.450, 6.00, 74.00);
  pocket(16.500, 174.650, 6.00, 74.00);
  pocket(16.500, 182.850, 6.00, 74.00);
  mark("M5", 4.500, 191.050);
  pocket(16.500, 191.050, 6.00, 74.00);
  pocket(104.900, 7.750, 6.00, 74.00);
  pocket(104.900, 15.950, 6.00, 74.00);
  pocket(104.900, 24.150, 6.00, 74.00);
  mark("M5.2", 92.900, 32.350);
  pocket(104.900, 32.350, 6.00, 74.00);
  pocket(104.900, 40.550, 6.00, 74.00);
  pocket(104.900, 48.750, 6.00, 74.00);
  mark("M6", 92.900, 56.950);
  pocket(104.900, 56.950, 6.00, 84.00);
  pocket(104.900, 65.150, 6.00, 84.00);
  pocket(104.900, 73.350, 6.00, 84.00);
  pocket(104.900, 81.550, 6.00, 84.00);
  pocket(104.900, 89.750, 6.00, 84.00);
  mark("M7", 92.900, 98.450);
  pocket(104.900, 98.450, 7.00, 84.00);
  pocket(104.900, 107.650, 7.00, 84.00);
  pocket(104.900, 116.850, 7.00, 84.00);
  pocket(104.900, 126.050, 7.00, 84.00);
  mark("M8", 92.900, 135.750);
  pocket(104.900, 135.750, 8.00, 94.00);
  pocket(104.900, 145.950, 8.00, 94.00);
  pocket(104.900, 156.150, 8.00, 94.00);
  pocket(104.900, 166.350, 8.00, 94.00);
  pocket(104.900, 176.550, 8.00, 94.00);
  pocket(104.900, 186.750, 8.00, 94.00);
  pocket(104.900, 196.950, 8.00, 94.00);
}
