// tap_extra_3 ДОП: 8 pockets
$fn = 28;
panel_w = 135.0;
panel_l = 205.7;
panel_h = 19.55;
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
  mark("M14", 4.500, 11.750);
  pocket(16.500, 11.750, 14.00, 114.00);
  pocket(16.500, 27.950, 14.00, 114.00);
  pocket(16.500, 44.150, 14.00, 114.00);
  mark("M15", 4.500, 60.850);
  pocket(16.500, 60.850, 15.00, 114.00);
  pocket(16.500, 78.050, 15.00, 114.00);
  mark("M16", 4.500, 95.750);
  pocket(16.500, 95.750, 16.00, 114.00);
  pocket(16.500, 113.950, 16.00, 114.00);
  pocket(16.500, 132.150, 16.00, 114.00);
}
