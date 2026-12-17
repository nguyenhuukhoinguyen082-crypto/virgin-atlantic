export var FlightStatus;
(function (FlightStatus) {
    FlightStatus["SCHEDULED"] = "SCHEDULED";
    FlightStatus["DELAYED"] = "DELAYED";
    FlightStatus["RESCHEDULED"] = "RESCHEDULED";
    FlightStatus["CHECKIN_OPEN"] = "CHECKIN_OPEN";
    FlightStatus["LINK_CLOSED"] = "LINK_CLOSED";
    FlightStatus["CANCELLED"] = "CANCELLED";
    FlightStatus["COMPLETED"] = "COMPLETED";
})(FlightStatus || (FlightStatus = {}));
export var CrewRoleType;
(function (CrewRoleType) {
    CrewRoleType["FLIGHT_DECK"] = "FLIGHT_DECK";
    CrewRoleType["CABIN_CREW"] = "CABIN_CREW";
    CrewRoleType["GROUND_CREW"] = "GROUND_CREW";
    CrewRoleType["BACKUP"] = "BACKUP";
})(CrewRoleType || (CrewRoleType = {}));
export var CabinClass;
(function (CabinClass) {
    CabinClass["UPPER"] = "UPPER";
    CabinClass["PREMIUM"] = "PREMIUM";
    CabinClass["ECONOMY"] = "ECONOMY";
})(CabinClass || (CabinClass = {}));
