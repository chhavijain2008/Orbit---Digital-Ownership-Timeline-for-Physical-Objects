// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title ORBITLifecycleRegistry
 * @notice Append-only registry of product passport commitments. Only hashes and opaque ids go on-chain.
 * @dev A commitment proves that data is unchanged since registration. It does not prove the data is true.
 */
contract ORBITLifecycleRegistry is Ownable {
    enum RecordType { NONE, INVOICE, REPAIR, CONDITION, OWNERSHIP, RESEARCH }

    struct Product {
        bytes32 identityHash;
        address registrar;
        uint64 registeredAt;
    }

    struct Record {
        bytes32 passportId;
        bytes32 recordHash;
        bytes32 previousId; // previous record of the same type, zero for the first
        RecordType recordType;
        address actor;
        uint64 timestamp;
    }

    mapping(address => bool) public isRegistrar;
    mapping(bytes32 => Product) private _products;
    mapping(bytes32 => Record) private _records;
    mapping(bytes32 => bytes32[]) private _history;
    mapping(bytes32 => mapping(RecordType => bytes32)) private _latest;

    event RegistrarUpdated(address indexed account, bool allowed);
    event ProductRegistered(bytes32 indexed passportId, bytes32 identityHash, address indexed registrar, uint256 timestamp);
    event RecordAdded(bytes32 indexed passportId, bytes32 indexed recordId, RecordType recordType, bytes32 recordHash, bytes32 previousId, address actor, uint256 timestamp);
    event OwnershipTransferred(bytes32 indexed passportId, bytes32 indexed recordId, bytes32 recordHash);

    error NotAuthorized();
    error EmptyValue();
    error AlreadyRegistered();
    error UnknownProduct();
    error InvalidRecordType();

    modifier onlyRegistrar() {
        if (!isRegistrar[msg.sender]) revert NotAuthorized();
        _;
    }

    constructor() Ownable(msg.sender) {
        isRegistrar[msg.sender] = true;
        emit RegistrarUpdated(msg.sender, true);
    }

    function setRegistrar(address account, bool allowed) external onlyOwner {
        isRegistrar[account] = allowed;
        emit RegistrarUpdated(account, allowed);
    }

    function registerProduct(bytes32 passportId, bytes32 identityHash) external onlyRegistrar {
        if (passportId == bytes32(0) || identityHash == bytes32(0)) revert EmptyValue();
        if (_products[passportId].registeredAt != 0) revert AlreadyRegistered();
        _products[passportId] = Product(identityHash, msg.sender, uint64(block.timestamp));
        emit ProductRegistered(passportId, identityHash, msg.sender, block.timestamp);
    }

    function addRecord(bytes32 passportId, bytes32 recordId, RecordType recordType, bytes32 recordHash) public onlyRegistrar {
        Product storage p = _products[passportId];
        if (p.registeredAt == 0) revert UnknownProduct();
        // Only the registrar that created the passport may extend it.
        if (p.registrar != msg.sender) revert NotAuthorized();
        if (recordType == RecordType.NONE) revert InvalidRecordType();
        if (recordId == bytes32(0) || recordHash == bytes32(0)) revert EmptyValue();
        if (_records[recordId].timestamp != 0) revert AlreadyRegistered();

        bytes32 previousId = _latest[passportId][recordType];
        _records[recordId] = Record(passportId, recordHash, previousId, recordType, msg.sender, uint64(block.timestamp));
        _history[passportId].push(recordId);
        _latest[passportId][recordType] = recordId;
        emit RecordAdded(passportId, recordId, recordType, recordHash, previousId, msg.sender, block.timestamp);
    }

    function addOwnershipTransfer(bytes32 passportId, bytes32 recordId, bytes32 recordHash) external {
        addRecord(passportId, recordId, RecordType.OWNERSHIP, recordHash);
        emit OwnershipTransferred(passportId, recordId, recordHash);
    }

    function verifyRecord(bytes32 passportId, bytes32 recordId, bytes32 recordHash) external view returns (bool) {
        Record storage r = _records[recordId];
        return r.timestamp != 0 && r.passportId == passportId && r.recordHash == recordHash;
    }

    function getProductDetails(bytes32 passportId) external view returns (Product memory) {
        return _products[passportId];
    }

    function getRecord(bytes32 recordId) external view returns (Record memory) {
        return _records[recordId];
    }

    function getProductHistory(bytes32 passportId) external view returns (bytes32[] memory) {
        return _history[passportId];
    }
}
