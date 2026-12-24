// panel_5: 10 pockets
$fn = 28;
panel_w = 136.0;
panel_l = 172.1;
panel_h = 17.55;
hinge_r = 4.0;
hinge_d = 3.3;
knuckle = 7.5;

module pocket(x, cy, d, length) {
  ch = d + 0.20;
  opening = max(1.15, d - 0.40);
  cz = panel_h - ch/2 - 0.45;
  translate([x, cy, cz]) rotate([0, 90, 0]) cylinder(h=length, d=ch);
  translate([x, cy - opening/2, cz]) cube([length, opening, panel_h - cz + 0.15]);
}

module mark(txt, x, cy) {
  translate([x, cy, panel_h - 0.6])
    linear_extrude(0.75) text(txt, size=3.4, font="Noto Sans", halign="left", valign="center");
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
  }
  pin_hole("left");
  pocket(17.500, 10.250, 11.50, 104.00);
  pocket(17.500, 23.450, 11.50, 104.00);
  mark("M12", 4.500, 37.150);
  pocket(17.500, 37.150, 12.50, 114.00);
  pocket(17.500, 51.350, 12.50, 114.00);
  pocket(17.500, 65.550, 12.50, 114.00);
  pocket(17.500, 79.750, 12.50, 114.00);
  mark("M14", 4.500, 94.950);
  pocket(17.500, 94.950, 14.50, 114.00);
  pocket(17.500, 111.150, 14.50, 114.00);
  pocket(17.500, 127.350, 14.50, 114.00);
  pocket(17.500, 143.550, 14.50, 114.00);
}
