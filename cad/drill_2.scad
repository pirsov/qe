// drill_2 СВЕРЛО: 17 pockets
$fn = 28;
panel_w = 167.0;
panel_l = 205.7;
panel_h = 14.45;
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
  mark("СВЕРЛО", 1.2, panel_l - 3.2);
  mark("7", 4.500, 8.200);
  pocket(16.500, 8.200, 7.00, 113.00);
  pocket(16.500, 17.300, 7.00, 113.00);
  mark("7.5", 4.500, 26.650);
  pocket(16.500, 26.650, 7.50, 113.00);
  pocket(16.500, 36.250, 7.50, 113.00);
  mark("8", 4.500, 46.100);
  pocket(16.500, 46.100, 8.00, 121.00);
  mark("8.5", 4.500, 56.450);
  pocket(16.500, 56.450, 8.50, 121.00);
  pocket(16.500, 67.050, 8.50, 121.00);
  mark("8.8", 4.500, 77.800);
  pocket(16.500, 77.800, 8.80, 129.00);
  pocket(16.500, 88.700, 8.80, 129.00);
  mark("9", 4.500, 99.700);
  pocket(16.500, 99.700, 9.00, 129.00);
  mark("9.5", 4.500, 111.050);
  pocket(16.500, 111.050, 9.50, 129.00);
  mark("10", 4.500, 122.900);
  pocket(16.500, 122.900, 10.00, 137.00);
  mark("10.2", 4.500, 135.100);
  pocket(16.500, 135.100, 10.20, 137.00);
  pocket(16.500, 147.400, 10.20, 137.00);
  mark("10.5", 4.500, 159.850);
  pocket(16.500, 159.850, 10.50, 137.00);
  mark("11", 4.500, 172.700);
  pocket(16.500, 172.700, 11.00, 146.00);
  pocket(16.500, 185.800, 11.00, 146.00);
}
