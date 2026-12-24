// drill_1 СВЕРЛО: 34 pockets
$fn = 28;
panel_w = 134.0;
panel_l = 205.7;
panel_h = 10.25;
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
    knuckles("right");
  }
  pin_hole("right");
  mark("СВЕРЛО", 1.2, panel_l - 3.2);
  mark("1", 4.500, 5.200);
  pocket(16.500, 5.200, 1.00, 38.00);
  mark("1.1", 4.500, 8.350);
  pocket(16.500, 8.350, 1.10, 40.00);
  pocket(16.500, 11.550, 1.10, 40.00);
  mark("1.5", 4.500, 14.950);
  pocket(16.500, 14.950, 1.50, 44.00);
  mark("1.75", 4.500, 18.675);
  pocket(16.500, 18.675, 1.75, 50.00);
  pocket(16.500, 22.525, 1.75, 50.00);
  mark("2", 4.500, 26.500);
  pocket(16.500, 26.500, 2.00, 53.00);
  mark("2.05", 4.500, 30.625);
  pocket(16.500, 30.625, 2.05, 53.00);
  pocket(16.500, 34.775, 2.05, 53.00);
  mark("2.5", 4.500, 39.150);
  pocket(16.500, 39.150, 2.50, 61.00);
  pocket(16.500, 43.750, 2.50, 61.00);
  mark("2.9", 4.500, 48.550);
  pocket(16.500, 48.550, 2.90, 65.00);
  pocket(16.500, 53.550, 2.90, 65.00);
  mark("3", 4.500, 58.600);
  pocket(16.500, 58.600, 3.00, 65.00);
  mark("3.3", 4.500, 63.850);
  pocket(16.500, 63.850, 3.30, 69.00);
  pocket(16.500, 69.250, 3.30, 69.00);
  mark("3.5", 4.500, 74.750);
  pocket(16.500, 74.750, 3.50, 74.00);
  mark("3.7", 4.500, 80.450);
  pocket(16.500, 80.450, 3.70, 79.00);
  pocket(16.500, 86.250, 3.70, 79.00);
  mark("4", 4.500, 92.200);
  pocket(16.500, 92.200, 4.00, 79.00);
  mark("4.2", 4.500, 98.400);
  pocket(16.500, 98.400, 4.20, 79.00);
  pocket(16.500, 104.700, 4.20, 79.00);
  mark("4.5", 4.500, 111.150);
  pocket(16.500, 111.150, 4.50, 84.00);
  pocket(16.500, 117.750, 4.50, 84.00);
  mark("5", 4.500, 124.600);
  pocket(16.500, 124.600, 5.00, 90.00);
  pocket(16.500, 131.700, 5.00, 90.00);
  mark("5.2", 4.500, 138.900);
  pocket(16.500, 138.900, 5.20, 90.00);
  pocket(16.500, 146.200, 5.20, 90.00);
  mark("5.5", 4.500, 153.650);
  pocket(16.500, 153.650, 5.50, 97.00);
  mark("6", 4.500, 161.500);
  pocket(16.500, 161.500, 6.00, 97.00);
  pocket(16.500, 169.600, 6.00, 97.00);
  mark("6.5", 4.500, 177.950);
  pocket(16.500, 177.950, 6.50, 105.00);
  mark("6.8", 4.500, 186.700);
  pocket(16.500, 186.700, 6.80, 113.00);
  pocket(16.500, 195.600, 6.80, 113.00);
}
